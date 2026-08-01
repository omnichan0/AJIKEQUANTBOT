/**
 * Settings Page — Feature Toggle Panel
 *
 * Admin sees all features (admin + user).
 * Non-admin users see only non-admin features.
 * Each feature has a toggle switch.
 */

import { useState, useEffect, useCallback } from "react";
import { Layout } from "@/components/layout";
import {
  Settings, Shield, ChevronRight, Loader2, RefreshCw,
  ToggleLeft, ToggleRight, Info,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
// Inline API helpers (same pattern as admin page)
function getInitData() {
  return window.Telegram?.WebApp?.initData ?? "";
}

async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    headers: { "x-telegram-init-data": getInitData() },
  });
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  return res.json() as Promise<T>;
}

async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-telegram-init-data": getInitData() },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(err.error ?? `API ${path} failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

interface FeatureItem {
  key: string;
  label: string;
  description: string;
  adminOnly: boolean;
  category: string;
  icon: string;
  enabled: boolean;
}

interface SettingsResponse {
  categories: Record<string, FeatureItem[]>;
  isAdmin: boolean;
}

export default function SettingsPage() {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState<string | null>(null);
  const { toast } = useToast();

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<SettingsResponse>("/miniapp/settings/features/grouped");
      setData(res);
    } catch (err) {
      toast({ title: "Error", description: "Couldn't load settings", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { loadSettings(); }, [loadSettings]);

  const handleToggle = async (feature: FeatureItem) => {
    setToggling(feature.key);
    try {
      await apiPost("/miniapp/settings/toggle", {
        feature: feature.key,
        enabled: !feature.enabled,
      });
      toast({
        title: `${feature.label} ${!feature.enabled ? "ON" : "OFF"}`,
        description: feature.description,
      });
      loadSettings();
    } catch (err: any) {
      const msg = err?.message?.includes("permission")
        ? "You don't have permission to toggle this feature"
        : "Failed to toggle feature";
      toast({ title: "Error", description: msg, variant: "destructive" });
    } finally {
      setToggling(null);
    }
  };

  if (loading) {
    return (
      <Layout>
        <div className="flex items-center justify-center min-h-[60vh]">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </Layout>
    );
  }

  if (!data) {
    return (
      <Layout>
        <div className="p-4 text-center text-muted-foreground">
          Failed to load settings.
          <Button onClick={loadSettings} variant="outline" className="mt-2">Retry</Button>
        </div>
      </Layout>
    );
  }

  const categories = Object.entries(data.categories);

  return (
    <Layout>
      <div className="p-4 space-y-4 pb-20">
        {/* Header */}
        <div className="flex items-center gap-2">
          <Settings className="h-5 w-5 text-primary" />
          <h1 className="text-xl font-bold">Settings</h1>
          {data.isAdmin && (
            <Badge variant="default" className="ml-auto">
              <Shield className="h-3 w-3 mr-1" /> Admin
            </Badge>
          )}
        </div>

        <p className="text-sm text-muted-foreground">
          Toggle features on or off. {data.isAdmin ? "You have full admin control." : "Some features are admin-managed."}
        </p>

        {/* Refresh */}
        <Button
          variant="ghost"
          size="sm"
          onClick={loadSettings}
          className="ml-auto flex items-center gap-1"
        >
          <RefreshCw className="h-3 w-3" /> Refresh
        </Button>

        {/* Feature Categories */}
        {categories.map(([category, features]) => {
          const visible = data.isAdmin ? features : features.filter(f => !f.adminOnly);
          if (visible.length === 0) return null;
          return (
            <Card key={category}>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold flex items-center gap-1">
                  {category}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {visible.map((feature) => (
                  <div
                    key={feature.key}
                    className="flex items-start justify-between gap-3 py-1"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-base">{feature.icon}</span>
                        <span className="text-sm font-medium">{feature.label}</span>
                        {feature.adminOnly && (
                          <Shield className="h-3 w-3 text-muted-foreground" />
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {feature.description}
                      </p>
                    </div>
                    <div className="flex-shrink-0 pt-0.5">
                      <Switch
                        checked={feature.enabled}
                        disabled={toggling === feature.key || (feature.adminOnly && !data.isAdmin)}
                        onCheckedChange={() => handleToggle(feature)}
                      />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          );
        })}

        {/* Footer */}
        <div className="text-center text-xs text-muted-foreground pt-2">
          <Info className="h-3 w-3 inline mr-1" />
          Changes take effect immediately.
        </div>
      </div>
    </Layout>
  );
}
