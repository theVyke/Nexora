import {
  createBrowserRouter,
  createMemoryRouter,
  type RouteObject,
} from 'react-router-dom';
import { WorkspacePage } from '@/features/workspace/WorkspacePage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';

export const appRoutes: RouteObject[] = [
  {
    path: '/',
    element: <DashboardPage />,
  },
  {
    path: '/demo',
    element: <DashboardPage key="demo" demo />,
  },
  {
    path: '/editor',
    element: <WorkspacePage />,
  },
  {
    path: '/workspaces/:workspaceId/canvases/:canvasId',
    element: <WorkspacePage />,
  },
];

export function createAppBrowserRouter() {
  return createBrowserRouter(appRoutes);
}

export function createAppMemoryRouter(initialEntries: string[] = ['/']) {
  return createMemoryRouter(appRoutes, { initialEntries });
}
