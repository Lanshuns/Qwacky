import styled from 'styled-components'

export const TabsContainer = styled.div`
  display: flex;
  gap: 0;
  margin-bottom: var(--qw-tabs-mb, 20px);
  border-bottom: 1px solid ${props => props.theme.borderLight};
`

export const Tab = styled.button<{ active?: boolean }>`
  flex: 1;
  padding: var(--qw-tab-pad, 10px 16px);
  background: none;
  border: none;
  border-bottom: 2px solid ${props => props.active ? props.theme.primary : 'transparent'};
  color: ${props => props.active ? props.theme.primaryText : props.theme.textSecondary};
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: all 0.15s ease;

  &:hover {
    color: ${props => props.active ? props.theme.primaryText : props.theme.text};
    background: ${props => props.active ? 'transparent' : props.theme.hover};
  }

  &:focus-visible {
    outline: 2px solid ${props => props.theme.borderFocus};
    outline-offset: -2px;
  }

  svg {
    font-size: 18px;
  }
`
