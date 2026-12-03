import { authed, csrfToken, request } from '@/shared/api/frappe.ts'

const resource = '/api/resource/Leave%20Application'
const method =
  '/api/method/hrms.hr.doctype.leave_application.leave_application.'
export interface Leave {
  name: string
  leave_type: string
  from_date: string
  to_date: string
  total_leave_days: number
  status: string
  docstatus: number
}
export interface Details {
  leave_allocation: Record<
    string,
    { total_leaves: number; remaining_leaves: number; leaves_taken: number }
  >
  leave_approver?: string
}
export interface LeaveInput {
  employee: string
  leave_type: string
  from_date: string
  to_date: string
  half_day: number
  half_day_date: string
  description: string
}
export const getDetails = (employee: string, date: string) =>
  authed(
    async (domain) =>
      (
        await request<{ message: Details }>(
          domain,
          `${method}get_leave_details?${new URLSearchParams({ employee, date })}`
        )
      ).message
  )
export const countDays = (input: LeaveInput) =>
  authed(
    async (domain) =>
      (
        await request<{ message: number }>(
          domain,
          `${method}get_number_of_leave_days?${new URLSearchParams({ ...input, half_day: String(input.half_day) })}`
        )
      ).message
  )
export const getLeaves = (employee: string) =>
  authed(async (domain) => {
    const result: Leave[] = []
    for (let start = 0; ; start += 100) {
      const query = new URLSearchParams({
        fields: JSON.stringify([
          'name',
          'leave_type',
          'from_date',
          'to_date',
          'total_leave_days',
          'status',
          'docstatus'
        ]),
        filters: JSON.stringify([['employee', '=', employee]]),
        order_by: 'from_date desc, name desc',
        limit_page_length: '100',
        limit_start: String(start)
      })
      const { data } = await request<{ data: Leave[] }>(
        domain,
        `${resource}?${query}`
      )
      result.push(...data)
      if (data.length < 100) return result
    }
  })
export const createLeave = (input: LeaveInput, approver?: string) =>
  authed(async (domain) => {
    if (
      !input.leave_type ||
      !input.from_date ||
      input.to_date < input.from_date
    )
      throw new Error('Revisa el tipo y las fechas de la solicitud.')
    return (
      await request<{ data: Leave }>(domain, resource, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Frappe-CSRF-Token': await csrfToken(domain)
        },
        body: JSON.stringify({
          ...input,
          doctype: 'Leave Application',
          status: 'Open',
          ...(approver ? { leave_approver: approver } : {})
        })
      })
    ).data
  })

export const canCancelLeave = (leave: Leave) =>
  (leave.docstatus === 0 || leave.docstatus === 1) &&
  (leave.status === 'Open' || leave.status === 'Approved')

export const cancelLeave = (leave: Leave, employee: string) =>
  authed(async (domain) => {
    const path = `${resource}/${encodeURIComponent(leave.name)}`
    const { data: current } = await request<{
      data: Leave & { employee: string }
    }>(domain, path)
    if (
      current.employee !== employee ||
      !canCancelLeave(current) ||
      current.docstatus !== leave.docstatus ||
      current.status !== leave.status
    ) {
      throw new Error(
        'La solicitud ha cambiado. Actualiza los datos antes de cancelarla.'
      )
    }
    const headers = {
      'Content-Type': 'application/json',
      'X-Frappe-CSRF-Token': await csrfToken(domain)
    }
    if (current.docstatus === 0) {
      await request(domain, path, { method: 'DELETE', headers })
      return null
    }
    const { message } = await request<{ message: Leave }>(
      domain,
      '/api/method/frappe.client.cancel',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ doctype: 'Leave Application', name: leave.name })
      }
    )
    return message
  })
