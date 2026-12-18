type Row = { seq: number; quote: { seq: number; deleted: boolean } | null; deleted: boolean };

export function replyTree(rows: Row[]) {
  const replies = new Map<number, number>();
  const threads = new Map<number, Set<number>>();
  // Sources precede their replies. Sharing the same set also connects siblings
  // whose parent is still outside the loaded history.
  for (const { seq, quote, deleted } of rows) {
    if (!quote || quote.deleted || deleted) continue;
    replies.set(seq, quote.seq);
    const thread = threads.get(quote.seq) ?? new Set([quote.seq]);
    thread.add(seq);
    threads.set(quote.seq, thread);
    threads.set(seq, thread);
  }
  return { replies, threads };
}
