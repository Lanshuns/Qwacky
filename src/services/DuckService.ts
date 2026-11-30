import { AuthService } from './AuthService'
import { StorageService } from './StorageService'
import { ImportExportService, ImportAddressesResult } from './ImportExportService'
import { LoginResponse, VerifyResponse, GenerateResponse, UserData, ReverseAlias, AddressSource, AddressStatusResponse, Address } from '../types'

export class DuckService {
  private auth: AuthService
  private storage: StorageService
  private importExport: ImportExportService
  
  constructor() {
    this.auth = new AuthService()
    this.storage = new StorageService()
    this.importExport = new ImportExportService()
  }

  async login(username: string): Promise<LoginResponse> {
    try {
      if (!username || typeof username !== 'string' || username.trim() === '') {
        return { status: 'error', message: 'Username is required' }
      }
      
      const response = await this.auth.requestOTP(username)
      return response
    } catch (error: unknown) {
      console.error('Login error:', error)
      return { 
        status: 'error', 
        message: error instanceof Error ? error.message : 'An unexpected error occurred during login' 
      }
    }
  }

  async verifyOTP(username: string, otp: string): Promise<VerifyResponse> {
    try {
      if (!username || typeof username !== 'string' || username.trim() === '') {
        return { status: 'error', message: 'Username is required' }
      }
      
      if (!otp || typeof otp !== 'string' || otp.trim() === '') {
        return { status: 'error', message: 'OTP is required' }
      }
      
      const response = await this.auth.verifyOTP(username, otp)
      if (response.status === 'success' && response.dashboard) {
        if (response.dashboard.user && !response.dashboard.user.username) {
          response.dashboard.user.username = username
        }

        await this.storage.saveUserData(response)
      }
      return response
    } catch (error: unknown) {
      console.error('OTP verification error:', error)
      return { 
        status: 'error', 
        message: error instanceof Error ? error.message : 'An unexpected error occurred during verification' 
      }
    }
  }

  async generateAddress(notes?: string, source?: AddressSource): Promise<GenerateResponse> {
    try {
      const userData = await this.storage.getUserData()
      if (!userData) {
        return { status: 'error', message: 'You need to login first' }
      }
      
      if (!userData.user || !userData.user.access_token) {
        return { status: 'error', message: 'Invalid user data. Please log in again.' }
      }
      
      const response = await this.auth.generateAddress(userData.user.access_token)
      if (response.status === 'success') {
        if (!response.address) {
          return { status: 'error', message: 'No address returned from the server' }
        }
        
        const neverSave = await this.storage.getNeverSaveAddresses()
        if (!neverSave) {
          await this.storage.saveGeneratedAddress(response.address, notes, source)
        }

        const latestUserData = await this.storage.getUserData()
        if (latestUserData) {
          await this.storage.updateAddressCount(1)
        }
      }
      return response
    } catch (error: unknown) {
      console.error('Error generating address:', error)
      return { 
        status: 'error', 
        message: error instanceof Error ? error.message : 'Unknown error generating address'
      }
    }
  }

  async getAddressStatus(address: string): Promise<AddressStatusResponse> {
    const token = await this.getAccessToken()
    if (!token) {
      return { status: 'error', message: 'You need to login first' }
    }
    const response = await this.auth.getAddressStatus(token, address)
    if (response.status === 'success') {
      await this.storage.updateAddressActive(address, response.active, false)
    }
    return response
  }

  async setAddressStatus(address: string, active: boolean): Promise<AddressStatusResponse> {
    const userData = await this.storage.getUserData()
    const token = userData?.user?.access_token
    if (!token) {
      return { status: 'error', message: 'You need to login first' }
    }
    if (!active && address === userData?.user?.username) {
      return { status: 'error', message: "Your main duck address can't be turned off in Qwacky." }
    }
    const response = await this.auth.setAddressStatus(token, address, active)
    if (response.status === 'success') {
      await this.storage.updateAddressActive(address, response.active)
    }
    return response
  }

  async addExistingAddress(address: string, active?: boolean): Promise<ImportAddressesResult> {
    const result = await this.importAddressList(address)
    if (result.success && result.count > 0 && active !== undefined) {
      await this.storage.updateAddressActive(address, active)
    }
    return result
  }

  private async getAccessToken(): Promise<string | null> {
    const userData = await this.storage.getUserData()
    return userData?.user?.access_token || null
  }

  async getUserData(): Promise<UserData | null> {
    try {
      return await this.storage.getUserData()
    } catch (error: unknown) {
      console.error('Error getting user data:', error)
      return null
    }
  }

  async deleteAccount(username: string): Promise<{ status: 'success' | 'error'; loggedOut?: boolean; message?: string }> {
    try {
      return await this.storage.deleteAccount(username)
    } catch (error: unknown) {
      console.error('Error deleting account:', error)
      return { status: 'error', message: error instanceof Error ? error.message : 'Unknown error deleting account' }
    }
  }

  async logout(): Promise<{ success: boolean, message?: string }> {
    try {
      await this.storage.clearStorage()
      return { success: true }
    } catch (error: unknown) {
      console.error('Error during logout:', error)
      return { 
        success: false, 
        message: error instanceof Error ? error.message : 'Unknown error during logout'
      }
    }
  }

  async getAddresses(): Promise<any[]> {
    try {
      return await this.storage.getAddresses()
    } catch (error: unknown) {
      console.error('Error getting addresses:', error)
      return []
    }
  }

  async updateAddressNotes(addressValue: string, notes: string): Promise<boolean> {
    try {
      if (!addressValue) {
        console.error('Cannot update notes: Address value is required')
        return false
      }
      
      return await this.storage.updateAddressNotes(addressValue, notes)
    } catch (error: unknown) {
      console.error('Error updating address notes:', error)
      return false
    }
  }

  async updateAddressTags(addressValue: string, tags: string[]): Promise<boolean> {
    try {
      if (!addressValue) {
        console.error('Cannot update tags: Address value is required')
        return false
      }

      return await this.storage.updateAddressTags(addressValue, tags)
    } catch (error: unknown) {
      console.error('Error updating address tags:', error)
      return false
    }
  }

  async deleteAddress(addressValue: string): Promise<boolean> {
    try {
      if (!addressValue) {
        console.error('Cannot delete address: Address value is required')
        return false
      }
      
      return await this.storage.deleteAddress(addressValue)
    } catch (error: unknown) {
      console.error('Error deleting address:', error)
      return false
    }
  }

  async getDeletedAddresses(): Promise<Address[]> {
    try {
      return await this.storage.getDeletedAddresses()
    } catch (error: unknown) {
      console.error('Error getting deleted addresses:', error)
      return []
    }
  }

  async purgeAddresses(addressValue: string | null): Promise<boolean> {
    try {
      return await this.storage.purgeAddresses(addressValue)
    } catch (error: unknown) {
      console.error('Error purging addresses:', error)
      return false
    }
  }

  async restoreAddress(addressValue: string): Promise<boolean> {
    try {
      if (!addressValue) return false
      return await this.storage.restoreAddress(addressValue)
    } catch (error: unknown) {
      console.error('Error restoring address:', error)
      return false
    }
  }

  async clearAllAddresses(): Promise<boolean> {
    try {
      return await this.storage.clearAllAddresses()
    } catch (error: unknown) {
      console.error('Error clearing all addresses:', error)
      return false
    }
  }

  async importAddresses(data: string): Promise<ImportAddressesResult> {
    try {
      return await this.importExport.importAddresses(data)
    } catch (error: unknown) {
      console.error('Error importing addresses:', error)
      return {
        success: false,
        count: 0,
        duplicates: 0,
        invalid: 0,
        error: error instanceof Error ? error.message : 'Unknown error importing addresses'
      }
    }
  }

  async importAddressList(text: string): Promise<ImportAddressesResult> {
    try {
      return await this.importExport.importAddressList(text)
    } catch (error: unknown) {
      console.error('Error importing address list:', error)
      return {
        success: false,
        count: 0,
        duplicates: 0,
        invalid: 0,
        error: error instanceof Error ? error.message : 'Unknown error importing addresses'
      }
    }
  }

  async saveReverseAlias(recipientEmail: string, alias: string, notes?: string): Promise<boolean> {
    try {
      if (!recipientEmail) return false
      if (await this.storage.getNeverSaveAddresses()) return true
      await this.storage.saveReverseAlias(recipientEmail, alias, notes)
      return true
    } catch (error: unknown) {
      console.error('Error saving reverse alias:', error)
      return false
    }
  }

  async getReverseAliases(): Promise<ReverseAlias[]> {
    try {
      return await this.storage.getReverseAliases()
    } catch (error: unknown) {
      console.error('Error getting reverse aliases:', error)
      return []
    }
  }

  async updateReverseAliasNotes(recipientEmail: string, notes: string): Promise<boolean> {
    try {
      if (!recipientEmail) return false
      return await this.storage.updateReverseAliasNotes(recipientEmail, notes)
    } catch (error: unknown) {
      console.error('Error updating reverse alias notes:', error)
      return false
    }
  }

  async updateReverseAliasTags(recipientEmail: string, tags: string[]): Promise<boolean> {
    try {
      if (!recipientEmail) return false
      return await this.storage.updateReverseAliasTags(recipientEmail, tags)
    } catch (error: unknown) {
      console.error('Error updating reverse alias tags:', error)
      return false
    }
  }

  async deleteReverseAlias(recipientEmail: string): Promise<boolean> {
    try {
      if (!recipientEmail) return false
      return await this.storage.deleteReverseAlias(recipientEmail)
    } catch (error: unknown) {
      console.error('Error deleting reverse alias:', error)
      return false
    }
  }

  async getDeletedReverseAliases(): Promise<ReverseAlias[]> {
    try {
      return await this.storage.getDeletedReverseAliases()
    } catch (error: unknown) {
      console.error('Error getting deleted reverse aliases:', error)
      return []
    }
  }

  async purgeReverseAliases(recipientEmail: string | null): Promise<boolean> {
    try {
      return await this.storage.purgeReverseAliases(recipientEmail)
    } catch (error: unknown) {
      console.error('Error purging reverse aliases:', error)
      return false
    }
  }

  async restoreReverseAlias(recipientEmail: string): Promise<boolean> {
    try {
      if (!recipientEmail) return false
      return await this.storage.restoreReverseAlias(recipientEmail)
    } catch (error: unknown) {
      console.error('Error restoring reverse alias:', error)
      return false
    }
  }

  async clearAllReverseAliases(): Promise<boolean> {
    try {
      return await this.storage.clearAllReverseAliases()
    } catch (error: unknown) {
      console.error('Error clearing reverse aliases:', error)
      return false
    }
  }

  async exportBackup(selectedAccounts: string[], includeSession: boolean) {
    try {
      return await this.importExport.exportBackup(selectedAccounts, includeSession)
    } catch (error: unknown) {
      console.error('Error exporting backup:', error)
      throw new Error(error instanceof Error ? error.message : 'Failed to export backup')
    }
  }

  async importBackup(data: string) {
    try {
      return await this.importExport.importBackup(data)
    } catch (error: unknown) {
      console.error('Error importing backup:', error)
      return {
        success: false,
        hasSession: false,
        error: error instanceof Error ? error.message : 'Unknown error importing backup'
      }
    }
  }
}
