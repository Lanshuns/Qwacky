import { AddressStatusResponse } from '../types'

export class AuthService {
  private headers: Record<string, string>

  constructor() {
    this.headers = {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36'
    }
  }

  async requestOTP(username: string) {
    try {
      const url = new URL('https://quack.duckduckgo.com/api/auth/loginlink');
      url.searchParams.set('user', username);
      const response = await fetch(
        url.toString(),
        { headers: this.headers }
      )
      if (response.ok) {
        return { status: 'success', needs_otp: true, message: 'OTP sent to your email!' }
      }
      if (response.status === 429) {
        return { status: 'error', message: 'Too many requests. Please wait a moment before trying again.' }
      }
      return { status: 'error', message: 'Failed to send OTP. Please try again later.' }
    } catch (error) {
      if (error instanceof TypeError && error.message === 'Failed to fetch') {
        return { status: 'error', message: 'Network error. Please check your internet connection.' }
      }
      return { status: 'error', message: error instanceof Error ? error.message : 'Unknown error' }
    }
  }

  async verifyOTP(username: string, otp: string) {
    try {
      const url = new URL('https://quack.duckduckgo.com/api/auth/login');
      url.searchParams.set('otp', otp);
      url.searchParams.set('user', username);
      const loginResponse = await fetch(
        url.toString(),
        { headers: this.headers }
      )
      if (loginResponse.status === 429) {
        return { status: 'error', message: 'Too many requests. Please wait a moment before trying again.' }
      }
      if (!loginResponse.ok) {
        return { status: 'error', message: 'Login failed. Please try again.' }
      }

      let loginData;
      try {
        loginData = await loginResponse.json();
      } catch {
        return { status: 'error', message: 'Invalid response from server.' };
      }

      if ('token' in loginData) {
        const headers = { ...this.headers, authorization: `Bearer ${loginData.token}` }
        const dashboardResponse = await fetch(
          'https://quack.duckduckgo.com/api/email/dashboard',
          { headers }
        )

        if (!dashboardResponse.ok) {
          return { status: 'error', message: 'Failed to load dashboard data.' }
        }

        let dashboardData;
        try {
          dashboardData = await dashboardResponse.json();
        } catch {
          return { status: 'error', message: 'Invalid response from server.' };
        }

        return {
          status: 'success',
          dashboard: dashboardData,
          access_token: loginData.token,
          message: 'Login successful!'
        }
      }
      
      return { status: 'error', message: 'Invalid passphrase. Please check the passphrase in your email and try again.' }
    } catch (error) {
      if (error instanceof TypeError && error.message === 'Failed to fetch') {
        return { status: 'error', message: 'Network error. Please check your internet connection.' }
      }
      return { status: 'error', message: error instanceof Error ? error.message : 'Unknown error' }
    }
  }

  async generateAddress(token: string) {
    try {
      const headers = { 
        ...this.headers, 
        'authorization': `Bearer ${token}`,
        'content-type': 'application/json'
      }
      
      const response = await fetch(
        'https://quack.duckduckgo.com/api/email/addresses',
        { 
          method: 'POST',
          headers
        }
      )
      
      if (response.status === 401) {
        return { status: 'error', message: 'Session expired. Please log in again.' }
      }
      if (response.status === 403) {
        return { status: 'error', message: 'DuckDuckGo refused the request. Try again in a few minutes, or log in again.' }
      }
      if (response.status === 429) {
        return { status: 'error', message: 'Rate limited by DuckDuckGo. Try again later.' }
      }
      if (!response.ok) {
        return { status: 'error', message: `DuckDuckGo returned error ${response.status}` }
      }
      
      let data;
      try {
        data = await response.json();
      } catch {
        return { status: 'error', message: 'Invalid response from server.' };
      }
      if (data.address) {
        return { 
          status: 'success', 
          address: data.address 
        }
      }
      throw new Error('Invalid response format')
    } catch (error) {
      return { 
        status: 'error', 
        message: error instanceof Error ? error.message : 'Unknown error' 
      }
    }
  }

  async getAddressStatus(token: string, address: string): Promise<AddressStatusResponse> {
    return this.requestAddressStatus(token, address, 'GET')
  }

  async setAddressStatus(token: string, address: string, active: boolean): Promise<AddressStatusResponse> {
    return this.requestAddressStatus(token, address, 'PUT', active)
  }

  private async requestAddressStatus(token: string, address: string, method: 'GET' | 'PUT', active?: boolean): Promise<AddressStatusResponse> {
    try {
      const url = new URL('https://quack.duckduckgo.com/api/email/addresses')
      url.searchParams.set('address', address)
      if (active !== undefined) url.searchParams.set('active', String(active))

      const response = await fetch(url.toString(), {
        method,
        headers: { ...this.headers, authorization: `Bearer ${token}` }
      })

      if (response.status === 401) {
        return { status: 'error', message: 'Session expired. Please log in again.' }
      }
      if (response.status === 403) {
        return { status: 'error', message: 'DuckDuckGo refused the request. Try again in a few minutes, or log in again.' }
      }
      if (response.status === 404) {
        return { status: 'error', message: 'This address was not found in this account.' }
      }
      if (response.status === 429) {
        return { status: 'error', message: 'Rate limited by DuckDuckGo. Try again later.' }
      }
      if (!response.ok) {
        return { status: 'error', message: `DuckDuckGo returned error ${response.status}` }
      }

      let data: { active?: unknown }
      try {
        data = await response.json()
      } catch {
        return { status: 'error', message: 'Invalid response from server.' }
      }
      if (typeof data.active !== 'boolean') {
        return { status: 'error', message: 'Invalid response from server.' }
      }
      return { status: 'success', active: data.active }
    } catch (error) {
      if (error instanceof TypeError) {
        return { status: 'error', message: 'Network error. Please check your internet connection.' }
      }
      return { status: 'error', message: error instanceof Error ? error.message : 'Unknown error' }
    }
  }
} 