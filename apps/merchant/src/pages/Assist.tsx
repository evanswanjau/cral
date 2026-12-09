import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AssistView } from "../components/auth/AssistView.js";
import { takeAssistTokenFromFragment } from "../lib/assist.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * `/assist#token=...` - where the Ops console sends a sales agent after the
 * owner reads them the code (Phase 3, PR AG3). Takes the token out of the
 * fragment into this tab's sessionStorage and goes straight to onboarding.
 * `?ended=1` is where Exit lands. On v2 since Phase 7 M10d
 * (`components/auth/AssistView.tsx`).
 */
export function Assist(): JSX.Element {
  usePageTitle("Filling in for an owner");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const ended = params.get("ended") === "1";
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (ended) return;
    if (takeAssistTokenFromFragment()) navigate("/onboarding", { replace: true });
    else setFailed(true);
  }, [ended, navigate]);

  if (ended || failed) return <AssistView ended={ended} />;
  return <div />;
}
