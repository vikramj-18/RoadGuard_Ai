import { useState } from 'react';
import { Shield } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AuthGate } from './components/AuthGate.tsx';
import { AppShell } from './components/layout/AppShell.tsx';
import { RoadguardProvider, useRoadguard } from './context/RoadguardContext.tsx';
import { AlertBanner } from './components/ui/Primitives.tsx';
import { CommandCentreView } from './views/CommandCentreView.tsx';
import { LiveTrafficView } from './views/LiveTrafficView.tsx';
import { BehaviourView } from './views/BehaviourView.tsx';
import { CollisionPredictionView } from './views/CollisionPredictionView.tsx';
import { RoadRiskView } from './views/RoadRiskView.tsx';
import { PedestrianSafetyView } from './views/PedestrianSafetyView.tsx';
import { DigitalTwinView } from './views/DigitalTwinView.tsx';
import { EmergencyResponseView } from './views/EmergencyResponseView.tsx';
import { GeospatialMapView } from './views/GeospatialMapView.tsx';
import { IncidentsView } from './views/IncidentsView.tsx';
import { AnalyticsReportsView } from './views/AnalyticsReportsView.tsx';
import { AgentObservatoryView } from './views/AgentObservatoryView.tsx';
import { DataManagementView } from './views/DataManagementView.tsx';
import { SettingsView } from './views/SettingsView.tsx';
import type { NavSection } from './types.ts';

function WorkspaceRouter() {
  const { user, authReady, signIn, dataError } = useRoadguard();
  const [active, setActive] = useState<NavSection>('command-centre');

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F3F6FA] dark:bg-[#080D18] text-slate-600 dark:text-slate-300 flex items-center justify-center p-6">
        <div className="text-center space-y-3 rg-fade-in">
          <div className="mx-auto w-10 h-10 rounded-lg bg-[#39A9FF]/15 border border-[#39A9FF]/35 flex items-center justify-center text-[#39A9FF]">
            <Shield className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <p className="font-display text-base font-semibold text-slate-900 dark:text-white tracking-tight">
              ROADGUARD AI
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Verifying operator session...</p>
          </div>
          <div className="mx-auto w-32 h-1 rounded-full overflow-hidden bg-slate-200 dark:bg-[#1E2D44]">
            <div className="h-full w-full rg-skeleton" />
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate onSignIn={signIn} />;
  }

  const renderSection = () => {
    switch (active) {
      case 'command-centre':
        return <CommandCentreView onNavigate={setActive} />;
      case 'live-traffic':
        return <LiveTrafficView />;
      case 'behaviour':
        return <BehaviourView />;
      case 'collision':
        return <CollisionPredictionView />;
      case 'road-risk':
        return <RoadRiskView />;
      case 'pedestrians':
        return <PedestrianSafetyView />;
      case 'digital-twin':
        return <DigitalTwinView />;
      case 'emergency':
        return <EmergencyResponseView />;
      case 'geospatial-map':
        return <GeospatialMapView />;
      case 'incidents':
        return <IncidentsView />;
      case 'analytics':
        return <AnalyticsReportsView />;
      case 'agents':
        return <AgentObservatoryView />;
      case 'data-management':
        return <DataManagementView />;
      case 'settings':
        return <SettingsView />;
    }
  };

  return (
    <AppShell active={active} onNavigate={setActive}>
      {dataError && <AlertBanner tone="error" message={dataError} className="mb-5" />}
      <div key={active} className="rg-view-enter">
        {renderSection()}
      </div>
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RoadguardProvider>
        <WorkspaceRouter />
      </RoadguardProvider>
    </ErrorBoundary>
  );
}
