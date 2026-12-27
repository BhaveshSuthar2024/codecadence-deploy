import { useEffect, useState } from "react";

/** False during SSR and first render (avoids a hydration mismatch), then true on Apple platforms. */
export function useIsMac() {
  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform));
  }, []);
  return isMac;
}
