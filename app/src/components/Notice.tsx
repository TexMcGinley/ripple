import { useEffect } from "react";
import { useAppActions, useAppState } from "../store/app-store";

export function Notice() {
  const { notice } = useAppState();
  const actions = useAppActions();

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => actions.dismissNotice(), 4200);
    return () => window.clearTimeout(timer);
  }, [notice, actions]);

  if (!notice) return null;
  return (
    <div className="notice" role="status">
      <span>{notice}</span>
      <button type="button" onClick={actions.dismissNotice}>
        Dismiss
      </button>
    </div>
  );
}