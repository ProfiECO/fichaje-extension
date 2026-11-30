import { useEffect, useRef, useState } from 'react'
import {
  countDays,
  createLeave,
  type Details,
  getDetails,
  getLeaves,
  type Leave,
  type LeaveInput
} from '@/features/leave/api.ts'
import { errorMessage } from '@/shared/lib/errors.ts'

const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const labels: Record<string, string> = {
  Open: 'Pendiente',
  Approved: 'Aprobada',
  Rejected: 'Rechazada',
  Cancelled: 'Cancelada'
}
export default function LeavePanel({ employee }: { employee: string }) {
  const today = dateKey(new Date())
  const [details, setDetails] = useState<Details>()
  const [leaves, setLeaves] = useState<Leave[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  )
  const [input, setInput] = useState<LeaveInput>({
    employee,
    leave_type: '',
    from_date: today,
    to_date: today,
    half_day: 0,
    half_day_date: today,
    description: ''
  })
  const [days, setDays] = useState<number>()
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision triggers an explicit refresh.
  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    Promise.all([getDetails(employee, input.from_date), getLeaves(employee)])
      .then(([next, rows]) => {
        if (!alive) return
        setDetails(next)
        setLeaves(rows)
        setInput((old) => ({
          ...old,
          leave_type:
            old.leave_type in next.leave_allocation
              ? old.leave_type
              : Object.keys(next.leave_allocation)[0] || ''
        }))
      })
      .catch((err) => {
        if (alive) setError(errorMessage(err))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [employee, input.from_date, revision])
  useEffect(() => {
    let alive = true
    setDays(undefined)
    if (!open || !input.leave_type || input.to_date < input.from_date) return
    const timer = setTimeout(() => {
      countDays(input)
        .then((value) => {
          if (alive) setDays(value)
        })
        .catch((err) => {
          if (alive) setError(errorMessage(err))
        })
    }, 250)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [input, open])
  const balance = details?.leave_allocation[input.leave_type]
  const offset = (month.getDay() + 6) % 7
  const length = new Date(
    month.getFullYear(),
    month.getMonth() + 1,
    0
  ).getDate()
  return (
    <section className='space-y-4'>
      <div className='flex items-center justify-between'>
        <h1 className='text-lg font-semibold'>Vacaciones</h1>
        <button
          type='button'
          className='btn-icon'
          aria-label='Actualizar vacaciones'
          disabled={loading || busy}
          onClick={() => setRevision((v) => v + 1)}
        >
          ↻
        </button>
      </div>
      {error && (
        <p role='alert' className='notice text-danger'>
          {error}
        </p>
      )}
      {notice && (
        <p role='status' className='notice'>
          {notice}
        </p>
      )}
      {loading && (
        <p role='status' className='text-muted'>
          Consultando ausencias…
        </p>
      )}
      <label>
        Tipo de ausencia
        <select
          value={input.leave_type}
          disabled={busy || loading}
          onChange={(e) => setInput({ ...input, leave_type: e.target.value })}
        >
          <option value='' disabled>
            Selecciona una asignación
          </option>
          {Object.keys(details?.leave_allocation || {}).map((type) => (
            <option key={type}>{type}</option>
          ))}
        </select>
      </label>
      {balance && (
        <div className='grid grid-cols-3 gap-2 rounded-xl border border-line p-3'>
          {[
            [balance.total_leaves, 'Asignados'],
            [balance.remaining_leaves, 'Disponibles'],
            [balance.leaves_taken, 'Disfrutados']
          ].map(([n, label]) => (
            <div key={label}>
              <strong className='block text-xl'>{n}</strong>
              <span className='text-[10px] text-muted'>{label}</span>
            </div>
          ))}
        </div>
      )}
      {!loading && details && !Object.keys(details.leave_allocation).length && (
        <p className='text-muted'>
          No tienes días asignados para esta fecha. Consulta con RR. HH.
        </p>
      )}
      {!open ? (
        <button
          type='button'
          className='btn-primary'
          disabled={!input.leave_type || loading}
          onClick={() => setOpen(true)}
        >
          + Solicitar vacaciones
        </button>
      ) : (
        <form
          className='leave-form space-y-3 rounded-xl border border-line p-3'
          onSubmit={async (event) => {
            event.preventDefault()
            if (lock.current || days === undefined || days <= 0) return
            lock.current = true
            setBusy(true)
            setError('')
            setNotice('')
            try {
              const saved = await createLeave(input, details?.leave_approver)
              setLeaves((old) => [saved, ...old])
              setOpen(false)
              setNotice(
                'Solicitud registrada en Frappe, pendiente de revisión.'
              )
              setRevision((v) => v + 1)
            } catch (err) {
              setError(
                `${errorMessage(err)} Comprueba las solicitudes en Frappe antes de reintentar si hubo un fallo de conexión.`
              )
            } finally {
              lock.current = false
              setBusy(false)
            }
          }}
        >
          <h2 className='font-semibold'>Solicitar ausencia</h2>
          <p className='text-xs text-muted'>
            La aprobación sigue la configuración de tu empresa.
          </p>
          <fieldset disabled={busy} className='space-y-3'>
            <div className='grid grid-cols-2 gap-2'>
              <label>
                Desde
                <input
                  type='date'
                  required
                  value={input.from_date}
                  onChange={(e) =>
                    setInput({
                      ...input,
                      from_date: e.target.value,
                      to_date:
                        // biome-ignore lint/complexity/useMathMinMax: ISO dates are strings.
                        input.to_date < e.target.value
                          ? e.target.value
                          : input.to_date,
                      half_day_date: e.target.value
                    })
                  }
                />
              </label>
              <label>
                Hasta
                <input
                  type='date'
                  required
                  min={input.from_date}
                  value={input.to_date}
                  onChange={(e) =>
                    setInput({ ...input, to_date: e.target.value })
                  }
                />
              </label>
            </div>
            <label className='flex items-center gap-2'>
              <input
                className='!m-0 !w-auto'
                type='checkbox'
                checked={!!input.half_day}
                onChange={(e) =>
                  setInput({ ...input, half_day: Number(e.target.checked) })
                }
              />
              Medio día
            </label>
            {!!input.half_day && (
              <label>
                Fecha del medio día
                <input
                  type='date'
                  required
                  min={input.from_date}
                  max={input.to_date}
                  value={input.half_day_date}
                  onChange={(e) =>
                    setInput({ ...input, half_day_date: e.target.value })
                  }
                />
              </label>
            )}
            <label>
              Descripción (opcional)
              <textarea
                rows={3}
                maxLength={250}
                value={input.description}
                onChange={(e) =>
                  setInput({ ...input, description: e.target.value })
                }
              />
            </label>
            <p role='status' className='rounded-lg bg-soft p-3'>
              {days === undefined
                ? 'Calculando días en Frappe…'
                : `${days} días · ${input.leave_type}`}
            </p>
            <div className='flex gap-2'>
              <button
                type='button'
                className='btn-secondary'
                onClick={() => setOpen(false)}
              >
                Cancelar
              </button>
              <button
                type='submit'
                className='btn-primary'
                disabled={loading || days === undefined || days <= 0}
              >
                {busy ? 'Enviando…' : 'Enviar solicitud'}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      <div className='rounded-xl border border-line p-3'>
        <div className='mb-3 flex items-center justify-between'>
          <button
            type='button'
            className='btn-icon'
            aria-label='Mes anterior'
            onClick={() =>
              setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
            }
          >
            ‹
          </button>
          <h2 className='capitalize'>
            {month.toLocaleDateString('es', { month: 'long', year: 'numeric' })}
          </h2>
          <button
            type='button'
            className='btn-icon'
            aria-label='Mes siguiente'
            onClick={() =>
              setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
            }
          >
            ›
          </button>
        </div>
        <div className='grid grid-cols-7 gap-1 text-center text-xs'>
          {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => (
            <span key={d} className='text-muted'>
              {d}
            </span>
          ))}
          {Array.from({ length: offset + length }, (_, i) => {
            const day = i - offset + 1
            const key = dateKey(
              new Date(month.getFullYear(), month.getMonth(), day)
            )
            const matches = leaves.filter(
              (l) =>
                l.docstatus !== 2 &&
                ['Open', 'Approved'].includes(l.status) &&
                l.from_date <= key &&
                l.to_date >= key
            )
            return (
              <span
                key={key}
                title={matches
                  .map((l) => `${l.leave_type}: ${labels[l.status]}`)
                  .join(', ')}
                className={`rounded-md py-2 ${day > 0 && matches.length ? 'bg-soft font-bold' : ''} ${key === today ? 'outline outline-accent' : ''}`}
              >
                {day > 0 ? day : ''}
              </span>
            )
          })}
        </div>
        <p className='mt-3 text-[10px] text-muted'>
          Sombreado: ausencias aprobadas o pendientes.
        </p>
      </div>
      <h2 className='font-semibold'>Mis solicitudes</h2>
      {!loading && !leaves.length && (
        <p className='text-xs text-muted'>Todavía no tienes solicitudes.</p>
      )}
      {leaves.map((leave) => (
        <article
          key={leave.name}
          className='rounded-lg border border-line bg-surface p-3'
        >
          <div className='flex justify-between gap-2'>
            <strong>{leave.leave_type}</strong>
            <span className='text-xs text-muted'>
              {leave.docstatus === 2
                ? 'Cancelada'
                : labels[leave.status] || leave.status}
            </span>
          </div>
          <p className='mt-1 text-xs text-muted'>
            {leave.from_date} → {leave.to_date} · {leave.total_leave_days} días
          </p>
        </article>
      ))}
    </section>
  )
}
