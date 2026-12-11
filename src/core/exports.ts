import type { Snapshot } from './types'
import { meta } from './workspace'
import { buildVoucher } from './endorsements'

export function exportHandoff(run: Snapshot, batchSize: number) {
  const voucher = buildVoucher(localStorage, run, batchSize)
  const text = JSON.stringify(voucher, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + run.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
