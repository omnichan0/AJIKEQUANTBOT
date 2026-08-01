import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { setTelegramInitDataGetter } from "@workspace/api-client-react";
import { useGetMiniAppProfile } from "@workspace/api-client-react";

import Home from "@/pages/home";
import Boxes from "@/pages/boxes";
import Subscription from "@/pages/subscription";
import Profile from "@/pages/profile";
import SettingsPage from "@/pages/settings";
import Chat from "@/pages/chat";
import Admin from "@/pages/admin";
import Platforms from "@/pages/platforms";
import Wallet from "@/pages/wallet";
import Build from "@/pages/build";
import TerminalPage from "@/pages/terminal";
import DeployPage from "@/pages/deploy";
import DbInspectorPage from "@/pages/dbinspector";
import AffiliatesPage from "@/pages/affiliates";
import HeatmapPage from "@/pages/heatmap";
import PortfolioPage from "@/pages/portfolio";
import JournalPage from "@/pages/journal";
import GoalsPage from "@/pages/goals";
import LeaderboardPage from "@/pages/leaderboard";
import TickerPage from "@/pages/ticker";
import AnalyticsPage from "@/pages/analytics";
import AlertsPage from "@/pages/alerts";
import NewsPage from "@/pages/newspage";
import ReferralsPage from "@/pages/referrals";
import LongFormPage from "@/pages/longform";
import ProjectsPage from "@/pages/projects";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

function TelegramGuard({ children }: { children: React.ReactNode }) {
  const [isReady, setIsReady] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    try {
      const tg = window.Telegram?.WebApp;
      if (tg) {
        tg.ready();
        tg.expand();
        if (tg.themeParams?.bg_color) {
          document.body.style.backgroundColor = tg.themeParams.bg_color;
        }
        const initData = tg.initData;
        if (initData) {
          setTelegramInitDataGetter(async () => initData);
        } else {
          // Inside Telegram WebApp but no initData (dev preview inside Telegram)
          console.warn("[AJIKE] No initData — API calls will be unauthenticated");
        }
      }
      // Always mark ready — hard-blocking the UI prevents debugging and
      // legitimate preview access. The API enforces auth independently.
      setIsReady(true);
    } catch (err) {
      console.error("Failed to initialize Telegram WebApp", err);
      setIsReady(true); // still load the app; individual pages handle auth errors
    }
  }, []);

  if (!isReady) {
    return (
      <div className="min-h-[100dvh] w-full flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  return <>{children}</>;
}

function Router() {
  const { data: profile } = useGetMiniAppProfile();
  const isAdmin = profile?.isAdmin ?? false;

  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/chat" component={Chat} />
      <Route path="/boxes" component={Boxes} />
      <Route path="/subscription" component={Subscription} />
      <Route path="/platforms" component={Platforms} />
      <Route path="/wallet" component={Wallet} />
      <Route path="/build" component={Build} />
      <Route path="/terminal" component={TerminalPage} />
      <Route path="/deploy" component={DeployPage} />
      <Route path="/db" component={DbInspectorPage} />
      <Route path="/affiliates" component={AffiliatesPage} />
      <Route path="/heatmap" component={HeatmapPage} />
      <Route path="/portfolio" component={PortfolioPage} />
      <Route path="/journal" component={JournalPage} />
      <Route path="/goals" component={GoalsPage} />
      <Route path="/leaderboard" component={LeaderboardPage} />
      <Route path="/ticker" component={TickerPage} />
      <Route path="/analytics" component={AnalyticsPage} />
      <Route path="/alerts" component={AlertsPage} />
      <Route path="/news" component={NewsPage} />
      <Route path="/referrals" component={ReferralsPage} />
      <Route path="/settings" component={SettingsPage} />
      <Route path="/longform" component={LongFormPage} />
      <Route path="/projects" component={ProjectsPage} />
      <Route path="/profile" component={Profile} />
      {isAdmin && <Route path="/admin" component={Admin} />}
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <TelegramGuard>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
        </TelegramGuard>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
