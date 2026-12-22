// Font sizes, line heights and corner radii come from the tokens (#1140; the scale is in docs/design_handoff_compies/01-tokens.md).
// The rule reads every string of a file, so a class in a template, in a bound class and in a script constant alike. A comment is no string.

/** One-offs: a value that belongs to one drawing and to no step of the scale. One line each, with its reason; a value used twice is a token. */
const ALLOWED = [
  // The Award ceremony's title grows with the stage around it, not with the page's type.
  { file: 'app/components/ceremony/AwardCeremony.vue', value: 'text-[clamp(32px,5vw,52px)]' },
]

const START = String.raw`(?<=^|[\s:!])`
const END = String.raw`(?=$|[\s/!])`
const SIDE = '(?:-(?:[trblse]|[trbl][lr]|[se][se]))?'
const OFF_SCALE = new RegExp(`${START}(?:${[
  // An absolute size. A colour (text-[#151515]) and a size relative to the text around it (em, inherit) pass.
  String.raw`text-\[(?!#|color:)[^\]\s]*\d(?:px|rem|pt|v[wh]|cq[a-z]+)[^\]\s]*\]`,
  // A line height behind a type step's slash (text-ui/5). A colour's opacity (text-ink/50) passes.
  String.raw`text-(?:caption|small|ui|label|body(?:-lg)?|h[2-4]|title|display(?:-xl)?|num-(?:xs|sm|md|lg|xl|hero))\/[^\s!]+`,
  String.raw`leading-\[[^\]\s]+\]`,
  String.raw`rounded${SIDE}-\[[^\]\s]+\]`,
  String.raw`\[(?:font-size|line-height|border-(?:(?:top|bottom)-(?:left|right)-|(?:start|end)-(?:start|end)-)?radius):[^\]\s]+\]`,
  // Tailwind's looser leadings: a group takes tight, snug or normal.
  'leading-(?:relaxed|loose)',
  // Tailwind's own names: the theme has none of them, so they would draw nothing.
  String.raw`text-(?:xs|sm|base|lg|[2-9]?xl)`,
  String.raw`rounded${SIDE}-[2-4]xl`,
].join('|')})${END}`, 'g')

/** @type {import('eslint').Rule.RuleModule} */
export const onTheScale = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { offScale: '„{{value}}“ is not on the scale: take a type step (text-caption … text-display-xl), a named leading or a named radius (01-tokens.md, #1140).' },
  },
  create(context) {
    const file = context.filename.replaceAll('\\', '/')
    const allowed = new Set(ALLOWED.filter(entry => file.endsWith(`/${entry.file}`)).map(entry => entry.value))
    const check = (node, text) => {
      if (typeof text !== 'string') return
      for (const value of new Set(text.match(OFF_SCALE))) if (!allowed.has(value)) context.report({ node, messageId: 'offScale', data: { value } })
    }
    const strings = {
      Literal: node => check(node, node.value),
      TemplateElement: node => check(node, node.value.cooked),
    }
    const vue = context.sourceCode.parserServices?.defineTemplateBodyVisitor
    return vue ? vue({ ...strings, VLiteral: node => check(node, node.value) }, strings) : strings
  },
}
