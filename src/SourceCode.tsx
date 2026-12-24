import './sourceCode.css'

export type SourceReferences = {
  references?: ReadonlySet<string>
  onOpen?: (target: string) => void
}

// Only direct references to files in this configuration can be opened.
function referenceTarget(key: string, value: string) {
  if (key === 'traffic' && value === './traffic.json') return 'traffic.json'
  if (key === 'data' && /^\.\/data\/(?!\.{1,2}$)[^/\\]+$/.test(value)) return value.slice(2)
}

export function SourceCode({ body, type, preview = false, references, onOpen }: SourceReferences & {
  body: string
  type: string
  preview?: boolean
}) {
  const lines = body.replace(/\n$/, '').split('\n')
  function highlight(line: string) {
    if (type === '文本' || type === 'Markdown') return line
    if (type === 'YAML' && references) {
      const scalar = /^(\s*(?:-\s+)?)([\w.-]+)(:\s+)(["']?)([^\s"'#]+)\4(\s*(?:#.*)?\r?)$/.exec(line)
      if (scalar) {
        const [, indent, key, separator, quote, value, trailing] = scalar
        const target = referenceTarget(key, value)
        const literal = !quote && /^(true|false|null|\d+(?:\.\d+)?)$/i.test(value)
        return <>
          {indent}<span className="art-syntax-key">{key}</span>{separator}{quote}
          {onOpen && target && references.has(target)
            ? <button type="button" className="psm-source-link" onClick={() => onOpen(target)}>{value}</button>
            : <span className={literal ? 'art-syntax-literal' : 'art-syntax-string'}>{value}</span>}
          {quote}{trailing && <span className="art-syntax-comment">{trailing}</span>}
        </>
      }
    }
    const tokens = line.split(
      /("(?:\\.|[^"\\])*"|'(?:''|[^'])*'|#[^\n]*|--[^\n]*|\b(?:true|false|null|SELECT|INSERT|UPDATE|CREATE|TABLE|INTO|VALUES|WHERE|FROM|SET|AND|ALTER|ADD|DELETE|EXPIRE)\b|\b\d+(?:\.\d+)?\b|[A-Za-z_][\w.-]*(?=:\s|:$))/gi,
    )
    return tokens.map((token, index) => {
      if (index % 2 === 0) return token
      let cls = 'key'
      if (/^#|^--/.test(token)) cls = 'comment'
      else if (/^["']/.test(token)) cls = /^\s*:/.test(tokens[index + 1] ?? '') ? 'key' : 'string'
      else if (/^(true|false|null|\d)/i.test(token)) cls = 'literal'
      else if (type === 'SQL') cls = 'keyword'
      return (
        <span key={index} className={'art-syntax-' + cls}>
          {token}
        </span>
      )
    })
  }
  return (
    <pre className={'art-source' + (preview ? ' wrap' : '')} aria-label={preview ? '格式化内容' : '文件源码'}>
      <code>
        {lines.map((line, i) => (
          <span className="art-code-line" key={i}>
            {!preview && <i aria-hidden="true">{i + 1}</i>}
            <span>{highlight(line) || ' '}</span>
          </span>
        ))}
      </code>
    </pre>
  )
}
