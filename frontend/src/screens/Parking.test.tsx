// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), getParking: vi.fn(), parkThought: vi.fn(), clearParked: vi.fn() }))
import * as api from '../api'
import Parking from './Parking'

afterEach(() => { cleanup(); vi.resetAllMocks() })

test('une pensée qui distrait se note en deux gestes, et le champ se referme pour reprendre la lecture', async () => {
  vi.mocked(api.getParking).mockResolvedValueOnce([]).mockResolvedValue([{ id: 4, text: 'Rappeler le garage', at: '2026-12-10' }])
  vi.mocked(api.parkThought).mockResolvedValue({ ok: true, id: 4 })
  render(<Parking />)
  fireEvent.click(await screen.findByText(/Une idée te distrait/))
  fireEvent.change(screen.getByLabelText('Ta pensée'), { target: { value: 'Rappeler le garage' } })
  fireEvent.keyDown(screen.getByLabelText('Ta pensée'), { key: 'Enter' })
  expect(await screen.findByText(/Notée/)).toBeTruthy()
  expect(api.parkThought).toHaveBeenCalledWith('Rappeler le garage')
  expect(screen.queryByLabelText('Ta pensée')).toBeNull() // retour à la lecture
  expect(screen.getByText(/1 idée garée/)).toBeTruthy()
})

test('en fin de leçon : les idées garées, à traiter une par une', async () => {
  vi.mocked(api.getParking).mockResolvedValueOnce([{ id: 1, text: 'Rappeler le garage', at: '2026-12-10' }, { id: 2, text: 'Acheter du café', at: '2026-12-10' }])
    .mockResolvedValue([{ id: 2, text: 'Acheter du café', at: '2026-12-10' }])
  vi.mocked(api.clearParked).mockResolvedValue({ ok: true })
  render(<Parking review />)
  expect(await screen.findByText('Rappeler le garage')).toBeTruthy()
  fireEvent.click(screen.getAllByText('Fait ✓')[0])
  expect(api.clearParked).toHaveBeenCalledWith(1)
  await screen.findByText('Acheter du café')
  expect(screen.queryByText('Rappeler le garage')).toBeNull()
})

test('la liste de fin de leçon voit une idée garée plus haut sur la même page', async () => {
  vi.mocked(api.getParking).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    .mockResolvedValue([{ id: 4, text: 'Rappeler le garage', at: '2026-12-10' }])
  vi.mocked(api.parkThought).mockResolvedValue({ ok: true, id: 4 })
  render(<><Parking /><Parking review /></>)
  fireEvent.click(await screen.findByText(/Une idée te distrait/))
  fireEvent.change(screen.getByLabelText('Ta pensée'), { target: { value: 'Rappeler le garage' } })
  fireEvent.click(screen.getByText('Noter'))
  expect(await screen.findByText('Rappeler le garage')).toBeTruthy()
})
