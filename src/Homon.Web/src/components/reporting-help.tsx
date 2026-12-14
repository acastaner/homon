import { ChevronRight } from 'lucide-react'

import { NOTICE_LINK } from '@/components/admin-classes'

/**
 * "How a script reports in" (critique F30): the Reporters and API keys pages hand out the key a
 * script needs and then said nothing about what to do with it; the contract lived only in the
 * repository (`docs/message-reporting.md`) and at `/api/v1/openapi.json`, neither linked from the
 * SPA. This is the smallest working call, with this installation's own address in it, and a link
 * to the machine-readable contract. It is a summary of that document, which stays the authority:
 * where they disagree the OpenAPI document wins, as the document itself says.
 *
 * A native `<details>`, closed by default: the administrator who already knows needs none of it,
 * and it costs one line until opened. The key is read from a file in the example on purpose (argv
 * is visible in `ps`), the same advice the document gives.
 */
export function ReportingHelp() {
  const origin = typeof window === 'undefined' ? 'https://homon.example' : window.location.origin

  return (
    <details className="group rounded-md border border-line bg-surface">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-3.5 text-[14px] font-medium [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden="true" size={16} strokeWidth={2} className="text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        How a script reports in
      </summary>
      <div className="flex flex-col gap-3 border-t border-line px-3.5 pt-3 pb-4 text-[14px]">
        <p className="max-w-[72ch] text-muted">
          A script sends one JSON document per run to <code className="mono text-text">POST /api/v1/messages</code>{' '}
          with its reporter's key. <code className="mono text-text">status</code> is <code className="mono">success</code>,{' '}
          <code className="mono">warning</code>, <code className="mono">failure</code>, <code className="mono">unknown</code> or{' '}
          <code className="mono">none</code>; <code className="mono text-text">recurrence</code> says when to expect the next
          one, and past it the row turns red on its own.
        </p>
        <pre className="mono overflow-x-auto rounded-md border border-line bg-bg p-3 text-[12.5px] leading-relaxed">{`curl -fsS -X POST ${origin}/api/v1/messages \\
  -H "Authorization: Bearer $(cat /etc/homon/backup.key)" \\
  -H 'Content-Type: application/json' \\
  -d '{"name": "nightly backup", "status": "success", "recurrence": "PT25H"}'`}</pre>
        <p className="max-w-[72ch] text-muted">
          <code className="mono">Content-Type: application/json</code> is required. Every field, status and response code
          is in the{' '}
          <a href="/api/v1/openapi.json" target="_blank" rel="noopener noreferrer" className={NOTICE_LINK}>
            API contract (OpenAPI)
          </a>{' '}
          and in <code className="mono">docs/message-reporting.md</code> in Homon's source.
        </p>
      </div>
    </details>
  )
}
