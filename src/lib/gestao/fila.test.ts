import { describe, expect, it } from 'vitest'
import { linkTelefone } from './fila'

describe('linkTelefone', () => {
  it('monta o wa.me com 55 + DDD + número', () => {
    expect(linkTelefone('(62) 99999-1234')).toBe('https://wa.me/5562999991234')
    expect(linkTelefone('+55 62 99999-1234')).toBe('https://wa.me/5562999991234')
    expect(linkTelefone('1234')).toBeNull()
    expect(linkTelefone(null)).toBeNull()
  })
})
