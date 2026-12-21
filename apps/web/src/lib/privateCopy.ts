// Keep one-time tokens out of screenshots and Feedback's form-field snapshot.
// Preserve the selection offsets so manual copy works without Clipboard API access.
export function privateCopy(value: string, token: string) {
  type Field = HTMLInputElement | HTMLTextAreaElement;
  return {
    value: token ? value.replaceAll(token, "•".repeat(token.length)) : value,
    onclick(event: MouseEvent & { currentTarget: Field }) {
      const { selectionStart, selectionEnd } = event.currentTarget;
      if (selectionStart === selectionEnd) event.currentTarget.select();
    },
    oncopy(event: ClipboardEvent & { currentTarget: Field }) {
      const { selectionStart, selectionEnd } = event.currentTarget;
      if (!event.clipboardData || selectionStart === null || selectionEnd === null) return;
      event.preventDefault();
      event.clipboardData.setData("text/plain", value.slice(selectionStart, selectionEnd));
    },
  };
}
