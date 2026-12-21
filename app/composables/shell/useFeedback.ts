/**
 * Whether the Feedback dialog is open (#1144). The dialog is mounted once in app.vue, outside the page and the user menu, so the footer's entry in
 * either variant opens it with `show` and the menu can close behind it.
 */
export function useFeedback() {
  const open = useState('feedback-open', () => false)
  return {
    open,
    show() {
      open.value = true
    },
  }
}
