import { Link } from "react-router-dom";
import { assistWords } from "../../lib/auth-view.js";
import { AuthShell } from "./AuthShell.js";

/**
 * The assist landing when it can't go on (Phase 7 M10d, v2): the agent
 * stopped (`?ended=1`) or the link didn't work. Props only.
 */
export function AssistView({ ended }: { ended: boolean }): JSX.Element {
  const words = assistWords(ended);
  return (
    <AuthShell panel="signin" heading={words.heading} subheading={words.subheading}>
      <p className="m-auth__text">
        You can close this tab. <Link to="/sign-in">Sign in</Link> is for owners only.
      </p>
    </AuthShell>
  );
}
