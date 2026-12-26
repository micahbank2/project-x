import { useEffect, useState } from "react";

const MINUTE = 60_000;

/** The time, renewed every minute. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a clock for "3m" labels and rows due back
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), MINUTE);
    return () => window.clearInterval(id);
  }, []);
  return now;
}
