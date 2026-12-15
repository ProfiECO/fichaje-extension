// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cancelLeave, getDetails, getLeaves } from '@/features/leave/api.ts'
import LeavePanel from '@/features/leave/LeavePanel.tsx'

vi.mock('@/features/leave/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/leave/api.ts')>()),
  cancelLeave: vi.fn(),
  getDetails: vi.fn(),
  getLeaves: vi.fn()
}))
const leave = {
  name: 'LEAVE-1',
  leave_type: 'Vacaciones',
  from_date: '2026-12-01',
  to_date: '2026-12-02',
  total_leave_days: 2,
  status: 'Open',
  docstatus: 0
}
beforeEach(() => {
  vi.clearAllMocks()
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
  vi.mocked(getDetails).mockResolvedValue({ leave_allocation: {} })
  vi.mocked(getLeaves).mockResolvedValue([leave])
})
afterEach(cleanup)
it('does not cancel until confirmed and allows returning', async () => {
  render(<LeavePanel employee='EMP-1' />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Cancelar solicitud del/ })
  )
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(cancelLeave).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Volver' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(cancelLeave).not.toHaveBeenCalled()
})
it('sends once while cancellation is pending and refreshes after success', async () => {
  let finish!: (value: null) => void
  vi.mocked(cancelLeave).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve
      })
  )
  render(<LeavePanel employee='EMP-1' />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Cancelar solicitud del/ })
  )
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelación' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancelando…' }))
  expect(cancelLeave).toHaveBeenCalledTimes(1)
  vi.mocked(getLeaves).mockResolvedValue([])
  finish(null)
  await screen.findByText('Solicitud pendiente retirada de Frappe.')
  await waitFor(() => expect(getLeaves).toHaveBeenCalledTimes(2))
  expect(
    screen.queryByRole('button', { name: /Cancelar solicitud del/ })
  ).toBeNull()
})
it('keeps the request visible if Frappe rejects cancellation', async () => {
  vi.mocked(cancelLeave).mockRejectedValue(new Error('Sin permisos'))
  render(<LeavePanel employee='EMP-1' />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Cancelar solicitud del/ })
  )
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelación' }))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('Sin permisos')
  expect(alert.closest('article')?.textContent).toContain('2026-12-01')
  expect(document.activeElement).toBe(alert)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(
    screen.getByRole('button', { name: /Cancelar solicitud del/ })
  ).toBeTruthy()
})
