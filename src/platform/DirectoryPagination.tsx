import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Select } from './ui'

export const pageSizes = [5, 10, 20, 50]
const options: [string, string][] = pageSizes.map(size => [String(size), size + ' 条/页'])

export function DirectoryPagination({ page, pages, pageSize, onPage, onSize }: {
  page: number
  pages: number
  pageSize: number
  onPage: (page: number) => void
  onSize: (size: number) => void
}) {
  const start = Math.max(1, Math.min(page - 2, pages - 4))
  const middle = Array.from({ length: Math.min(5, pages) }, (_, index) => start + index)
  const numbers = [...new Set([1, ...middle, pages])]
  return <nav className="pf-pagination" aria-label="列表分页">
    <button className="pf-page-button" aria-label="上一页" disabled={page === 1} onClick={() => onPage(page - 1)}>
      <ChevronLeft size={14} />
    </button>
    {numbers.map((n, index) => <span className="pf-page-slot" key={n}>
      {index > 0 && n - numbers[index - 1] > 1 && <span aria-hidden="true">…</span>}
      <button className="pf-page-button" aria-label={'第 ' + n + ' 页'} aria-current={page === n ? 'page' : undefined}
        onClick={() => onPage(n)}>{n}</button>
    </span>)}
    <button className="pf-page-button" aria-label="下一页" disabled={page === pages} onClick={() => onPage(page + 1)}>
      <ChevronRight size={14} />
    </button>
    <Select label="每页条数" value={String(pageSize)} options={options} onChange={value => onSize(Number(value))} />
  </nav>
}
