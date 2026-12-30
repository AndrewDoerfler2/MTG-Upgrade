import { createBrowserRouter, Link, RouterProvider, useRouteError } from "react-router";
import { AuthProvider } from "./auth/AuthContext";
import { Layout } from "./components/Layout";
import { RequireAuth } from "./components/RequireAuth";
import { EmptyState } from "./components/ui";
import { BlockedPage } from "./pages/BlockedPage";
import { DeckEditorPage } from "./pages/DeckEditorPage";
import { DeckViewPage } from "./pages/DeckViewPage";
import { FriendsPage } from "./pages/FriendsPage";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ScanPage } from "./pages/ScanPage";
import { TablePage } from "./pages/TablePage";

function NotFoundPage() {
  return (
    <EmptyState title="Page not found">
      <p>
        <Link to="/">Back to home</Link>
      </p>
    </EmptyState>
  );
}

function RouteError() {
  const error = useRouteError();
  const message = error instanceof Error ? error.message : "An unexpected error happened.";
  return (
    <div className="state state--error" role="alert">
      <p className="state__title">This page hit an error</p>
      <p className="state__body">{message}</p>
      <p>
        <Link to="/">Back to home</Link>
      </p>
    </div>
  );
}

const router = createBrowserRouter([
  { path: "/login", element: <LoginPage />, errorElement: <RouteError /> },
  {
    element: <RequireAuth />,
    errorElement: <RouteError />,
    children: [
      {
        element: <Layout />,
        children: [
          { index: true, element: <HomePage /> },
          { path: "u/:username", element: <ProfilePage /> },
          { path: "friends", element: <FriendsPage /> },
          { path: "blocked", element: <BlockedPage /> },
          { path: "decks/new", element: <DeckEditorPage /> },
          { path: "decks/:id", element: <DeckViewPage /> },
          { path: "decks/:id/edit", element: <DeckEditorPage /> },
          { path: "table/:id", element: <TablePage /> },
          { path: "scan", element: <ScanPage /> },
          { path: "*", element: <NotFoundPage /> }
        ]
      }
    ]
  }
]);

export function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  );
}
