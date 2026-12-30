import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { ErrorMessage, Loading } from "./ui";

/** Guards routes that need a session. A 401 anywhere drops the user here, to /login. */
export function RequireAuth() {
  const { status, errorMessage, refresh } = useAuth();
  const location = useLocation();

  if (status === "loading") return <Loading label="Checking your session" />;
  if (status === "error") {
    return (
      <ErrorMessage
        title="Could not check your session"
        error={new Error(errorMessage ?? "Try again in a moment.")}
        onRetry={() => void refresh()}
      />
    );
  }
  if (status === "anonymous") {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}
