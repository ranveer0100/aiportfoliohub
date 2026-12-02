import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { CommonPage } from './pages/CommonPage.tsx';
import { InitiativesPage } from './pages/InitiativesPage.tsx';
import { AgentPage } from './pages/AgentPage.tsx';
import { AccessPage } from './pages/AccessPage.tsx';
import { ClassicPage } from './pages/ClassicPage.tsx';

/** One route per page. Pages not yet ported open in the classic dashboard (see ClassicPage). */
export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="common" element={<CommonPage />} />
        <Route path="initiatives" element={<InitiativesPage />} />
        <Route path="agent" element={<AgentPage />} />
        <Route path="access" element={<AccessPage />} />
        <Route path="submit" element={<ClassicPage title="Submit an initiative" />} />
        <Route path="queue" element={<ClassicPage title="Review queue" />} />
        <Route path="registry" element={<ClassicPage title="Capability registry" />} />
        <Route path="domains" element={<ClassicPage title="Domain dashboard" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
