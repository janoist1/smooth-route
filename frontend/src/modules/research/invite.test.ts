import { expect, it } from 'vitest'
import { inviteLink } from './invite'

it('builds a fragment invite link that never reaches a server', () => {
  expect(inviteLink('a-b_c', 'https://simaut.hu/')).toBe('https://simaut.hu/#kutatas=a-b_c')
  expect(inviteLink('a-b_c', 'http://localhost:5181')).toBe('http://localhost:5181/#kutatas=a-b_c')
})
