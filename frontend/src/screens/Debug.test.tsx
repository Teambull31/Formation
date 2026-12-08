// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import * as api from '../api'
import Debug from './Debug'

vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>()
  return { ...real, checkDebug: vi.fn() }
})

const ex = { title: 'la CI', file: 'ci.yml', symptom: 'Invalid workflow file', seen_in: 'FAUX : with', hints: ['un', 'deux'], broken: 'a:\nb: 1\n' }

beforeEach(() => localStorage.clear())

test('édite le fichier cassé, vérifie, révèle les indices un par un', async () => {
  vi.mocked(api.checkDebug).mockResolvedValue({ passed: true, output: 'réparé' })
  const onPassed = vi.fn()
  render(<Debug lessonId="ci1" ex={ex} onSeen={() => {}} onPassed={onPassed} />)
  const area = screen.getByLabelText('ci.yml') as HTMLTextAreaElement
  expect(area.value).toBe(ex.broken)
  expect(document.querySelector('.gutter')?.textContent).toBe('1\n2\n3') // numéros de ligne, comme dans le symptôme
  fireEvent.change(area, { target: { value: 'a:\n  b: 1\n' } })
  expect(localStorage.getItem('debug:ci1')).toBe('a:\n  b: 1\n') // brouillon gardé tant que ce n'est pas réparé
  fireEvent.click(screen.getByText('Indice 1/2'))
  expect(screen.getByText('Indice 1 : un')).toBeTruthy()
  fireEvent.click(screen.getByText('Vérifier'))
  await waitFor(() => expect(onPassed).toHaveBeenCalled())
  expect(api.checkDebug).toHaveBeenCalledWith('ci1', 'a:\n  b: 1\n')
  expect(localStorage.getItem('debug:ci1')).toBeNull() // réparé : on repartira du fichier cassé
})
