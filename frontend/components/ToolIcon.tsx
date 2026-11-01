const paths: Record<string, string> = {
  spark: "m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3ZM20 2v4m-2-2h4",
  bag: "M5 8h14l2 13H3L5 8Zm3 0V6a4 4 0 0 1 8 0v2",
  copy: "M8 8h12v13H8V8ZM4 16H2V2h13v2m-3 8 5 3-5 3v-6Z",
  image: "M19 10v10H3V4h10M3 16l5-5 5 5 3-3 3 3M18 2v6m-3-3h6M7 7h.01",
  detail: "M6 3h12a2 2 0 0 1 2 2v16H4V5a2 2 0 0 1 2-2ZM8 7h8m-8 5h8m-8 5h5",
  video: "M3 5h18v15H3V5Zm6 4 6 4-6 4V9ZM7 2v3m10-3v3",
  canvas: "M5 2v20M19 2v20M2 5h20M2 19h20",
  history: "M3 11a9 9 0 1 1 2 7M3 4v7h7m2-4v6l4 2",
};
export function ToolIcon({ name }: { name: string }) {
  return <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] || paths.spark} /></svg>;
}
