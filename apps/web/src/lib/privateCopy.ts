// Keep one-time tokens out of screenshots and Feedback's form-field snapshot.
// Preserve the selection offsets so manual copy works without Clipboard API access.
export function privateCopy(value: string, token: string) {
  type Field = HTMLInputElement | HTMLTextAreaElement;
  return {
    value: value.replace(token, "•".repeat(token.length)),
    onclick: (event: MouseEvent & { currentTarget: Field }) => event.currentTarget.select(),
    oncopy(event: ClipboardEvent & { currentTarget: Field }) {
      const { selectionStart, selectionEnd } = event.currentTarget;
      if (!event.clipboardData || selectionStart === null || selectionEnd === null) return;
      event.preventDefault();
      event.clipboardData.setData("text/plain", value.slice(selectionStart, selectionEnd));
    },
  };
}
