import { readdirSync, readFileSync } from 'node:fs'
import { basename, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compileScript, parse } from 'vue/compiler-sfc'

// No native `title` in a component (#1039, spec #1037 § The tooltip, stories 7 and 10): every tooltip is AppTooltip, so a User never sees the
// browser's next to the app's. An `<iframe>`'s `title` is its accessible name, not a tooltip, and stays; an SVG's `<title>` is an element, not
// this attribute. A `title` on a component counts too, unless the component declares it as a prop: else it falls through to its root element.
const APP = resolve(import.meta.dirname, '../../app')

const files: string[] = []
const walk = (dir: string) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name)
    if (entry.isDirectory()) walk(path)
    else if (entry.name.endsWith('.vue')) files.push(path)
  }
}
walk(APP)

const components = new Map(files.map(file => [basename(file, '.vue'), file]))

const NODE_ELEMENT = 1
const ATTRIBUTE = 6
const DIRECTIVE = 7
const TAG_ELEMENT = 0
const TAG_COMPONENT = 1

type TemplateNode = {
  type: number
  tag?: string
  tagType?: number
  props?: { type: number, name: string, arg?: { content?: string }, loc: { start: { line: number } } }[]
  children?: TemplateNode[]
  branches?: TemplateNode[]
}

const declared = new Map<string, boolean>()
/** Whether a component of the app declares `title` as a prop (the SFC compiler's bindings, as `defineProps` resolves them). */
function declaresTitle(file: string): boolean {
  if (!declared.has(file)) {
    const { descriptor } = parse(readFileSync(file, 'utf8'), { filename: file })
    const bindings = descriptor.scriptSetup || descriptor.script ? compileScript(descriptor, { id: 'native-title' }).bindings : undefined
    declared.set(file, bindings?.title === 'props')
  }
  return declared.get(file)!
}

/** Each native `title` a component's source sets, as `<tag> line n`: in the template, and on an element its render functions build with `h('tag', {…})`. */
export function nativeTitles(source: string, filename = 'Probe.vue'): string[] {
  const hits: string[] = []
  const { descriptor } = parse(source, { filename })
  const visit = (node: TemplateNode) => {
    if (node.type === NODE_ELEMENT && node.tag !== 'iframe') {
      for (const prop of node.props ?? []) {
        const isTitle = (prop.type === ATTRIBUTE && prop.name === 'title') || (prop.type === DIRECTIVE && prop.name === 'bind' && prop.arg?.content === 'title')
        if (!isTitle) continue
        const file = node.tagType === TAG_COMPONENT ? components.get(node.tag!) : undefined
        const native = node.tagType === TAG_ELEMENT || (node.tagType === TAG_COMPONENT && !(file && declaresTitle(file)))
        if (native) hits.push(`<${node.tag}> line ${prop.loc.start.line}`)
      }
    }
    for (const child of node.children ?? []) visit(child)
    for (const branch of node.branches ?? []) visit(branch)
  }
  if (descriptor.template?.ast) visit(descriptor.template.ast as unknown as TemplateNode)
  const script = `${descriptor.script?.content ?? ''}\n${descriptor.scriptSetup?.content ?? ''}`
  for (const match of script.matchAll(/\bh\(\s*'([a-z][\w-]*)'\s*,\s*\{[^}]*\btitle\b/g)) {
    if (match[1] !== 'iframe') hits.push(`h('${match[1]}') in script`)
  }
  return hits
}

describe('no native title in a component (#1039)', () => {
  it('no component or page of the app sets one', () => {
    const hits = files.flatMap(file => nativeTitles(readFileSync(file, 'utf8'), file).map(hit => `${relative(APP, file).replaceAll('\\', '/')}: ${hit}`))

    expect(hits).toEqual([])
  })

  it('fails on a title added to an element, static or bound, and on one an element of a render function gets', () => {
    expect(nativeTitles('<template><span title="Voll">x</span></template>')).toEqual(['<span> line 1'])
    expect(nativeTitles('<template>\n<button :title="label" /></template>')).toEqual(['<button> line 2'])
    expect(nativeTitles(`<script setup lang="ts">\nconst link = () => h('a', { href: '/', title: 'Neu' })\n</script>`)).toEqual([`h('a') in script`])
  })

  it('fails on a title that falls through a component, and not on a component\'s own title prop', () => {
    expect(nativeTitles('<template><TagChip :color="1" title="Strategie" /></template>')).toEqual(['<TagChip> line 1'])
    expect(nativeTitles('<template><AppSheet :open="true" title="Teilen" /></template>')).toEqual([])
  })

  it('leaves an iframe\'s title, its accessible name', () => {
    expect(nativeTitles('<template><iframe src="/clip" title="Clip" /></template>')).toEqual([])
  })
})
