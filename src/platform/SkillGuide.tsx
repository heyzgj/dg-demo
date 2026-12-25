import { CopyAction } from './CopyAction'
import { exampleCommand, retryExample, routingExample } from '../devGround'
import type { Notify } from './ui'
import backdrop from '../assets/guide/cases.png'
import './skillGuide.css'

const examplePrompts = [retryExample, routingExample]

export function SkillGuide({ notify }: { notify: Notify }) {
  return (
    <div className="sk-guide" role="group" aria-label="场景示例">
      <img className="guide-backdrop" alt="" src={backdrop} draggable={false} />
      <div className="guide-examples">
        {examplePrompts.map(text => {
          const split = text.search(/[。？]/) + 1
          return (
            <CopyAction key={text} className="guide-case" label={'复制指令：' + text}
              title="复制到已安装 sandbox-cp 的 Agent 中使用" value={exampleCommand(text)} iconSize={15} notify={notify}>
              <span className="guide-query">
                <strong>/sandbox-cp</strong>{' '}{text.slice(0, split)}<br />{text.slice(split)}
              </span>
            </CopyAction>
          )
        })}
      </div>
    </div>
  )
}
