import { beforeEach, expect, it, vi } from 'vitest'
import {
  cancelLeave,
  countDays,
  createLeave,
  getLeaves
} from '@/features/leave/api.ts'
import { request } from '@/shared/api/frappe.ts'

vi.mock('@/shared/api/frappe.ts', () => ({
  authed: (fn: (domain: string) => unknown) => fn('https://hr.example'),
  csrfToken: async () => 'csrf',
  request: vi.fn()
}))
beforeEach(() => vi.clearAllMocks())
it('creates an open request without approving or submitting it', async () => {
  vi.mocked(request).mockResolvedValue({ data: { name: 'LEAVE-1' } })
  await createLeave(
    {
      employee: 'EMP-1',
      leave_type: 'Vacaciones',
      from_date: '2026-12-01',
      to_date: '2026-12-02',
      half_day: 0,
      half_day_date: '2026-12-01',
      description: 'Descanso'
    },
    'manager@example.com'
  )
  const options = vi.mocked(request).mock.calls[0][2]
  expect(JSON.parse(String(options?.body))).toMatchObject({
    status: 'Open',
    leave_approver: 'manager@example.com',
    employee: 'EMP-1'
  })
  expect(JSON.parse(String(options?.body))).not.toHaveProperty('docstatus')
  expect(options?.headers).toHaveProperty('X-Frappe-CSRF-Token', 'csrf')
})
it('uses server holiday calculations', async () => {
  vi.mocked(request).mockResolvedValue({ message: 1.5 })
  expect(
    await countDays({
      employee: 'EMP-1',
      leave_type: 'Vacaciones',
      from_date: '2026-12-01',
      to_date: '2026-12-03',
      half_day: 1,
      half_day_date: '2026-12-01',
      description: ''
    })
  ).toBe(1.5)
})
it('filters requests to the current employee', async () => {
  vi.mocked(request).mockResolvedValue({ data: [] })
  await getLeaves('EMP-1')
  const url = new URL(
    String(vi.mocked(request).mock.calls[0][1]),
    'https://hr.example'
  )
  expect(JSON.parse(url.searchParams.get('filters') || '')).toEqual([
    ['employee', '=', 'EMP-1']
  ])
})

const pending = {
  name: 'LEAVE/1',
  employee: 'EMP-1',
  leave_type: 'Vacaciones',
  from_date: '2026-12-01',
  to_date: '2026-12-02',
  total_leave_days: 2,
  status: 'Open',
  docstatus: 0
}
it('withdraws only the confirmed draft using DELETE', async () => {
  vi.mocked(request)
    .mockResolvedValueOnce({ data: pending })
    .mockResolvedValueOnce({})
  expect(await cancelLeave(pending, 'EMP-1')).toBeNull()
  expect(vi.mocked(request).mock.calls[1]).toEqual([
    'https://hr.example',
    '/api/resource/Leave%20Application/LEAVE%2F1',
    expect.objectContaining({
      method: 'DELETE',
      headers: expect.objectContaining({ 'X-Frappe-CSRF-Token': 'csrf' })
    })
  ])
})
it('cancels submitted requests through Frappe instead of deleting', async () => {
  const approved = { ...pending, docstatus: 1, status: 'Approved' }
  vi.mocked(request)
    .mockResolvedValueOnce({ data: approved })
    .mockResolvedValueOnce({ message: { ...approved, docstatus: 2 } })
  expect(await cancelLeave(approved, 'EMP-1')).toMatchObject({ docstatus: 2 })
  expect(vi.mocked(request).mock.calls[1][1]).toBe(
    '/api/method/frappe.client.cancel'
  )
})
it.each([
  { ...pending, employee: 'OTHER' },
  { ...pending, docstatus: 1, status: 'Approved' },
  { ...pending, docstatus: 2 },
  { ...pending, status: 'Rejected' }
])('rejects stale or unrelated requests before mutation', async (current) => {
  vi.mocked(request).mockResolvedValueOnce({ data: current })
  await expect(cancelLeave(pending, 'EMP-1')).rejects.toThrow('ha cambiado')
  expect(request).toHaveBeenCalledTimes(1)
})
it('propagates permission errors without deleting a submitted document', async () => {
  const approved = { ...pending, docstatus: 1, status: 'Approved' }
  vi.mocked(request)
    .mockResolvedValueOnce({ data: approved })
    .mockRejectedValueOnce(new Error('Sin permisos'))
  await expect(cancelLeave(approved, 'EMP-1')).rejects.toThrow('Sin permisos')
  expect(request).toHaveBeenCalledTimes(2)
})
