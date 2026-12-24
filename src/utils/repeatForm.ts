import { makeRepeat, repeatKind, type RepeatKind } from "./repeat";

/** What a task form stores. A repeat needs a deadline, so an empty one becomes `today`. */
export function repeatOnSave({ kind, deadline, saved, today }: {
  kind: RepeatKind | "";
  deadline: string;
  saved?: { repeat?: string; deadline?: string };
  today: string;
}): { deadline: string; repeat?: string } {
  if (!kind) return { deadline, repeat: undefined };
  const due = deadline || today;
  // Untouched repeat is passed through: "monthly:31" now due Feb 28 must not become "monthly:28".
  const unchanged = saved?.repeat && repeatKind(saved.repeat) === kind && saved.deadline === due;
  return { deadline: due, repeat: unchanged ? saved.repeat : makeRepeat(kind, due) };
}
