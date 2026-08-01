import { Link, useLocation } from "wouter";
import { Activity, Wallet, User, MessageCircle, Zap, Layers, Bell, BarChart2, Newspaper, Gift, Grid3x3, PieChart, BookOpen, Target, Trophy, Code2, Settings, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { useGetMiniAppProfile } from "@workspace/api-client-react";

export function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { data: profile } = useGetMiniAppProfile();
  const isAdmin = profile?.isAdmin ?? false;

  const userNavItems = [
    { href: "/",          label: "Console",  icon: Activity    },
    { href: "/chat",      label: "Chat",     icon: MessageCircle },
    { href: "/ticker",    label: "Ticker",   icon: BarChart2   },
    { href: "/alerts",    label: "Alerts",   icon: Bell        },
    { href: "/wallet",    label: "Wallet",   icon: Wallet      },
    { href: "/build",     label: "Build",    icon: Code2       },
    { href: "/analytics", label: "P&L",      icon: Activity    },
    { href: "/news",      label: "News",     icon: Newspaper   },
    { href: "/referrals", label: "Refer",    icon: Gift        },
    { href: "/heatmap",   label: "Heatmap",  icon: Grid3x3     },
    { href: "/portfolio", label: "Portfolio", icon: PieChart    },
    { href: "/journal",   label: "Journal",  icon: BookOpen    },
    { href: "/goals",     label: "Goals",    icon: Target      },
    { href: "/leaderboard", label: "Top",    icon: Trophy      },
    { href: "/profile",   label: "Identity", icon: User        },
    { href: "/projects",  label: "Projects",  icon: FileText   },
    { href: "/projects",  label: "Projects",  icon: FileText   },
    { href: "/settings",  label: "Settings", icon: Settings   },
  ];

  const adminNavItems = [
    { href: "/",          label: "Console",  icon: Activity    },
    { href: "/chat",      label: "Chat",     icon: MessageCircle },
    { href: "/ticker",    label: "Ticker",   icon: BarChart2   },
    { href: "/alerts",    label: "Alerts",   icon: Bell        },
    { href: "/analytics", label: "P&L",      icon: Activity    },
    { href: "/news",      label: "News",     icon: Newspaper   },
    { href: "/build",     label: "Build",    icon: Code2       },
    { href: "/admin",     label: "Control",  icon: Zap         },
    { href: "/referrals", label: "Refer",    icon: Gift        },
    { href: "/heatmap",   label: "Heatmap",  icon: Grid3x3     },
    { href: "/portfolio", label: "Portfolio", icon: PieChart    },
    { href: "/journal",   label: "Journal",  icon: BookOpen    },
    { href: "/goals",     label: "Goals",    icon: Target      },
    { href: "/leaderboard", label: "Top",    icon: Trophy      },
    { href: "/profile",   label: "Identity", icon: User        },
    { href: "/projects",  label: "Projects",  icon: FileText   },
    { href: "/settings",  label: "Settings", icon: Settings   },
  ];

  const navItems = isAdmin ? adminNavItems : userNavItems;

  return (
    <div className="flex flex-col min-h-[100dvh] w-full max-w-md mx-auto bg-background text-foreground relative overflow-hidden">
      {/* Background glow — command center feel */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[150%] h-[200px] bg-primary/5 rounded-full blur-[100px] pointer-events-none" />

      {isAdmin && (
        <div className="absolute top-0 right-0 left-0 h-0.5 bg-gradient-to-r from-transparent via-primary/60 to-transparent" />
      )}

      <main className="flex-1 overflow-y-auto pb-20 p-4 scroll-smooth">
        <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
          {children}
        </div>
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-50 bg-card/80 backdrop-blur-xl border-t border-border pb-6 pt-2">
        <div className="flex items-center h-12 max-w-md mx-auto px-2 overflow-x-auto gap-1 scrollbar-hide">
          {navItems.map((item) => {
            const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex flex-col items-center justify-center w-full h-full space-y-1 transition-colors relative",
                  isActive ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {isActive && (
                  <span className="absolute top-0 w-8 h-[2px] bg-primary rounded-b-full shadow-[0_0_8px_rgba(var(--primary),0.8)]" />
                )}
                <Icon
                  className={cn(
                    "w-5 h-5",
                    isActive ? "drop-shadow-[0_0_8px_rgba(var(--primary),0.5)]" : "",
                    item.href === "/admin" ? "text-yellow-400" : "",
                  )}
                />
                <span className={cn(
                  "text-[10px] font-mono tracking-wider uppercase",
                  item.href === "/admin" && isAdmin ? "text-yellow-400" : "",
                )}>
                  {item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
