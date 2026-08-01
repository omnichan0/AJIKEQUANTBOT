import { useState, useEffect, useCallback } from "react";
import { Layout } from "@/components/layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { 
  Code2, FolderOpen, FileText, Play, Download, Trash2, 
  FolderPlus, FilePlus, Terminal, Eye, Package, GitBranch,
  Loader2, ChevronRight, ChevronDown, FileCode
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useGetMiniAppProfile } from "@workspace/api-client-react";

interface ProjectFile {
  name: string;
  type: "file" | "dir";
  size: number;
}

interface Project {
  name: string;
  fileCount: number;
  sizeBytes: number;
}

type BuildSubTab = "projects" | "files" | "editor" | "terminal" | "preview" | "deploy";

export default function Build() {
  const { data: profile } = useGetMiniAppProfile();
  const [activeTab, setActiveTab] = useState<BuildSubTab>("projects");
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>("");
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [currentFile, setCurrentFile] = useState<string>("");
  const [fileContent, setFileContent] = useState<string>("");
  const [fileTree, setFileTree] = useState<Record<string, boolean>>({});
  const [terminalOutput, setTerminalOutput] = useState<string>("");
  const [terminalCmd, setTerminalCmd] = useState<string>("");
  const [aiPrompt, setAiPrompt] = useState<string>("");
  const [loading, setLoading] = useState<string>("");
  const [newFileName, setNewFileName] = useState<string>("");
  const [showNewFile, setShowNewFile] = useState(false);

  // ── API helpers ────────────────────────────────────────────────────────────
  const apiBase = import.meta.env.VITE_API_BASE ?? "";

  const apiCall = useCallback(async (endpoint: string, opts?: RequestInit) => {
    const tg = (window as any).Telegram?.WebApp;
    const initData = tg?.initData ?? "";
    const res = await fetch(`${apiBase}${endpoint}`, {
      ...opts,
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Init-Data": initData,
        ...(opts?.headers ?? {}),
      },
    });
    if (!res.ok) throw new Error(`API ${res.status}`);
    return res.json();
  }, [apiBase]);

  // ── Load projects ──────────────────────────────────────────────────────────
  const loadProjects = useCallback(async () => {
    try {
      setLoading("projects");
      const data = await apiCall("/api/dev/projects");
      setProjects(data.projects ?? []);
    } catch { setProjects([]); }
    finally { setLoading(""); }
  }, [apiCall]);

  useEffect(() => { loadProjects(); }, [loadProjects]);

  // ── Load files ─────────────────────────────────────────────────────────────
  const loadFiles = useCallback(async (project: string, path?: string) => {
    try {
      setLoading("files");
      const data = await apiCall(`/api/dev/ls?project=${project}${path ? `&path=${path}` : ""}`);
      setFiles(data.files ?? []);
    } catch { setFiles([]); }
    finally { setLoading(""); }
  }, [apiCall]);

  // ── Select project ──────────────────────────────────────────────────────────
  const selectProject = (project: string) => {
    setSelectedProject(project);
    setActiveTab("files");
    loadFiles(project);
  };

  // ── Read file ──────────────────────────────────────────────────────────────
  const readFile = async (path: string) => {
    try {
      setLoading("read");
      const data = await apiCall(`/api/dev/read?project=${selectedProject}&path=${encodeURIComponent(path)}`);
      if (data.ok) {
        setCurrentFile(path);
        setFileContent(data.content ?? "");
        setActiveTab("editor");
      }
    } catch { /* best effort */ }
    finally { setLoading(""); }
  };

  // ── Save file ──────────────────────────────────────────────────────────────
  const saveFile = async () => {
    if (!currentFile || !selectedProject) return;
    try {
      setLoading("save");
      await apiCall("/api/dev/write", {
        method: "POST",
        body: JSON.stringify({ project: selectedProject, path: currentFile, content: fileContent }),
      });
    } catch { /* best effort */ }
    finally { setLoading(""); }
  };

  // ── Execute terminal command ───────────────────────────────────────────────
  const execCommand = async () => {
    if (!terminalCmd || !selectedProject) return;
    try {
      setLoading("exec");
      setTerminalOutput(`$ ${terminalCmd}\n`);
      const data = await apiCall("/api/dev/exec", {
        method: "POST",
        body: JSON.stringify({ project: selectedProject, command: terminalCmd }),
      });
      setTerminalOutput(prev => prev + (data.stdout ?? "") + (data.stderr ? `\n[stderr]\n${data.stderr}` : "") + `\n[exit: ${data.exitCode}]\n`);
      setTerminalCmd("");
    } catch (err) {
      setTerminalOutput((prev) => prev + `Error: ${err}\n`);
    }
    finally { setLoading(""); }
  };

  // ── AI code generation ───────────────────────────────────────────────────────
  const generateAiCode = async () => {
    if (!aiPrompt || !selectedProject) return;
    try {
      setLoading("ai");
      setTerminalOutput("AJIKE is generating code...\n");
      const data = await apiCall("/api/dev/aicode", {
        method: "POST",
        body: JSON.stringify({ project: selectedProject, instruction: aiPrompt }),
      });
      if (data.ok && data.content) {
        setFileContent(data.content);
        setTerminalOutput((prev) => prev + `✓ Code generated (${data.content.length} chars)\n`);
      } else {
        setTerminalOutput((prev) => prev + `Failed: ${data.message ?? "unknown"}\n`);
      }
      setAiPrompt("");
    } catch (err) {
      setTerminalOutput((prev) => prev + `Error: ${err}\n`);
    }
    finally { setLoading(""); }
  };

  // ── Create new file ──────────────────────────────────────────────────────────
  const createFile = async () => {
    if (!newFileName || !selectedProject) return;
    try {
      setLoading("create");
      await apiCall("/api/dev/write", {
        method: "POST",
        body: JSON.stringify({ project: selectedProject, path: newFileName, content: "" }),
      });
      setNewFileName("");
      setShowNewFile(false);
      loadFiles(selectedProject);
      readFile(newFileName);
    } catch { /* best effort */ }
    finally { setLoading(""); }
  };

  // ── Export project ──────────────────────────────────────────────────────────
  const exportProject = async () => {
    if (!selectedProject) return;
    try {
      setLoading("export");
      window.open(`${apiBase}/api/dev/export?project=${selectedProject}`, "_blank");
    } catch { /* best effort */ }
    finally { setLoading(""); }
  };

  // ── File icon ──────────────────────────────────────────────────────────────
  const getFileIcon = (name: string, type: string) => {
    if (type === "dir") return <FolderOpen className="w-4 h-4 text-blue-400" />;
    const ext = name.split(".").pop()?.toLowerCase();
    if (["ts", "tsx", "js", "jsx"].includes(ext ?? "")) return <FileCode className="w-4 h-4 text-yellow-400" />;
    if (["py"].includes(ext ?? "")) return <FileCode className="w-4 h-4 text-green-400" />;
    if (["rs"].includes(ext ?? "")) return <FileCode className="w-4 h-4 text-orange-400" />;
    if (["go"].includes(ext ?? "")) return <FileCode className="w-4 h-4 text-cyan-400" />;
    if (["json"].includes(ext ?? "")) return <FileText className="w-4 h-4 text-amber-400" />;
    return <FileText className="w-4 h-4 text-muted-foreground" />;
  };

  return (
    <Layout>
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Code2 className="w-5 h-5 text-primary" />
            <h1 className="text-lg font-bold">AJIKE Build</h1>
            {selectedProject && (
              <Badge variant="outline" className="text-xs">
                <GitBranch className="w-3 h-3 mr-1" />
                {selectedProject}
              </Badge>
            )}
          </div>
          {selectedProject && (
            <Button size="sm" variant="outline" onClick={exportProject}>
              <Download className="w-3 h-3 mr-1" /> Export
            </Button>
          )}
        </div>

        {/* Sub-tabs */}
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as BuildSubTab)}>
          <TabsList className="grid w-full grid-cols-6">
            <TabsTrigger value="projects" className="text-xs">Projects</TabsTrigger>
            <TabsTrigger value="files" className="text-xs" disabled={!selectedProject}>Files</TabsTrigger>
            <TabsTrigger value="editor" className="text-xs" disabled={!selectedProject}>Editor</TabsTrigger>
            <TabsTrigger value="terminal" className="text-xs" disabled={!selectedProject}>Terminal</TabsTrigger>
            <TabsTrigger value="preview" className="text-xs" disabled={!selectedProject}>Preview</TabsTrigger>
            <TabsTrigger value="deploy" className="text-xs" disabled={!selectedProject}>Deploy</TabsTrigger>
          </TabsList>

          {/* ── Projects Tab ── */}
          <TabsContent value="projects" className="space-y-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <FolderOpen className="w-4 h-4" /> Your Projects
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {loading === "projects" && <Loader2 className="w-4 h-4 animate-spin mx-auto" />}
                {projects.length === 0 && loading !== "projects" && (
                  <p className="text-xs text-muted-foreground text-center py-4">
                    No projects yet. Ask AJIKE to build one with /buildapp or /code
                  </p>
                )}
                {projects.map((proj) => (
                  <div
                    key={proj.name}
                    onClick={() => selectProject(proj.name)}
                    className="flex items-center justify-between p-3 rounded-lg border border-border hover:border-primary cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <FolderOpen className="w-4 h-4 text-blue-400" />
                      <span className="text-sm font-medium">{proj.name}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant="outline" className="text-xs">{proj.fileCount} files</Badge>
                      <span>{(proj.sizeBytes / 1024).toFixed(1)}KB</span>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            {/* Quick build prompt */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-primary" /> Ask AJIKE to Build
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <Input
                  placeholder="Describe what you want to build..."
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                />
                <Button
                  className="w-full"
                  size="sm"
                  onClick={async () => {
                    if (!aiPrompt) return;
                    try {
                      setLoading("build");
                      const data = await apiCall("/api/dev/create-from-prompt", {
                        method: "POST",
                        body: JSON.stringify({ prompt: aiPrompt }),
                      });
                      if (data.ok) {
                        setAiPrompt("");
                        loadProjects();
                        if (data.project) selectProject(data.project);
                      }
                    } catch { /* best effort */ }
                    finally { setLoading(""); }
                  }}
                >
                  {loading === "build" ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Code2 className="w-4 h-4 mr-2" />}
                  Build New Project
                </Button>
                <p className="text-xs text-muted-foreground">
                  AJIKE will design the architecture, write all files, and create the project.
                </p>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ── Files Tab ── */}
          <TabsContent value="files" className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Files in {selectedProject}</span>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setShowNewFile(!showNewFile)}>
                  <FilePlus className="w-3 h-3" />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => loadFiles(selectedProject)}>
                  <FolderOpen className="w-3 h-3" />
                </Button>
              </div>
            </div>
            {showNewFile && (
              <div className="flex gap-2">
                <Input
                  placeholder="path/to/file.ext"
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  className="text-xs"
                />
                <Button size="sm" onClick={createFile}>Create</Button>
              </div>
            )}
            <ScrollArea className="h-[50vh]">
              <div className="space-y-1">
                {loading === "files" && <Loader2 className="w-4 h-4 animate-spin mx-auto" />}
                {files.map((file) => (
                  <div
                    key={file.name}
                    onClick={() => file.type === "file" ? readFile(file.name) : loadFiles(selectedProject, file.name)}
                    className="flex items-center gap-2 p-2 rounded hover:bg-muted cursor-pointer transition-colors"
                  >
                    {getFileIcon(file.name, file.type)}
                    <span className={cn("text-sm", file.type === "dir" && "font-medium")}>{file.name}</span>
                    {file.type === "file" && (
                      <span className="text-xs text-muted-foreground ml-auto">{file.size}b</span>
                    )}
                    {file.type === "dir" && <ChevronRight className="w-3 h-3 ml-auto text-muted-foreground" />}
                  </div>
                ))}
                {files.length === 0 && loading !== "files" && (
                  <p className="text-xs text-muted-foreground text-center py-4">No files. Create one above.</p>
                )}
              </div>
            </ScrollArea>
          </TabsContent>

          {/* ── Editor Tab ── */}
          <TabsContent value="editor" className="space-y-2">
            {currentFile ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-mono text-primary">{currentFile}</span>
                  <Button size="sm" onClick={saveFile} disabled={loading === "save"}>
                    {loading === "save" ? <Loader2 className="w-3 h-3 animate-spin" /> : "Save"}
                  </Button>
                </div>
                <textarea
                  value={fileContent}
                  onChange={(e) => setFileContent(e.target.value)}
                  className="w-full h-[55vh] p-3 rounded-lg border border-border bg-muted/20 font-mono text-xs resize-none focus:outline-none focus:ring-1 focus:ring-primary"
                  spellCheck={false}
                />
                {/* AI code assist */}
                <div className="flex gap-2">
                  <Input
                    placeholder="Ask AJIKE to modify this file..."
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    className="text-xs"
                  />
                  <Button size="sm" onClick={generateAiCode} disabled={loading === "ai"}>
                    {loading === "ai" ? <Loader2 className="w-3 h-3 animate-spin" /> : "AI Edit"}
                  </Button>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center h-[50vh] text-muted-foreground">
                <FileText className="w-8 h-8 mb-2 opacity-50" />
                <p className="text-sm">Select a file to edit</p>
              </div>
            )}
          </TabsContent>

          {/* ── Terminal Tab ── */}
          <TabsContent value="terminal" className="space-y-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Terminal className="w-4 h-4" /> Terminal — {selectedProject}
            </div>
            <ScrollArea className="h-[50vh] rounded-lg border border-border bg-black/90 p-3">
              <pre className="text-xs font-mono text-green-400 whitespace-pre-wrap">
                {terminalOutput || "$ Ready. Type a command below."}
              </pre>
            </ScrollArea>
            <div className="flex gap-2">
              <Input
                placeholder="Enter command..."
                value={terminalCmd}
                onChange={(e) => setTerminalCmd(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && execCommand()}
                className="text-xs font-mono"
              />
              <Button size="sm" onClick={execCommand} disabled={loading === "exec"}>
                {loading === "exec" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
              </Button>
            </div>
          </TabsContent>

          {/* ── Preview Tab ── */}
          <TabsContent value="preview" className="space-y-2">
            <Card>
              <CardContent className="pt-4">
                <div className="flex items-center gap-2 mb-3">
                  <Eye className="w-4 h-4 text-primary" />
                  <span className="text-sm font-medium">Project Preview</span>
                </div>
                <p className="text-xs text-muted-foreground mb-3">
                  Preview your project's output. If it's a web app, AJIKE can serve a preview here.
                </p>
                <Button
                  size="sm"
                  className="w-full"
                  onClick={async () => {
                    try {
                      setLoading("preview");
                      const data = await apiCall(`/api/dev/preview?project=${selectedProject}`);
                      if (data.url) {
                        window.open(data.url, "_blank");
                      }
                    } catch { /* best effort */ }
                    finally { setLoading(""); }
                  }}
                >
                  {loading === "preview" ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Eye className="w-4 h-4 mr-2" />}
                  Launch Preview
                </Button>
                <div className="mt-3 p-3 rounded-lg border border-dashed border-border text-center">
                  <p className="text-xs text-muted-foreground">
                    For web apps: AJIKE runs a local server and shows a live preview.
                    For other projects: view output in the Terminal tab.
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ── Deploy Tab ── */}
          <TabsContent value="deploy" className="space-y-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Package className="w-4 h-4" /> Deploy
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Export your project as a ZIP, ready to deploy to Render, Railway, Vercel, Docker, or any platform.
                </p>
                <Button className="w-full" onClick={exportProject}>
                  <Download className="w-4 h-4 mr-2" /> Export as ZIP
                </Button>
                <div className="space-y-2">
                  <p className="text-xs font-medium">Deployment targets:</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button size="sm" variant="outline" onClick={() => window.open("https://render.com", "_blank")}>
                      Render
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => window.open("https://railway.app", "_blank")}>
                      Railway
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => window.open("https://vercel.com", "_blank")}>
                      Vercel
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => window.open("https://docker.com", "_blank")}>
                      Docker
                    </Button>
                  </div>
                </div>
                {profile?.isAdmin && (
                  <div className="pt-2 border-t border-border">
                    <p className="text-xs font-medium mb-2">Admin: Direct Deploy</p>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="w-full"
                      onClick={async () => {
                        try {
                          setLoading("deploy");
                          await apiCall("/api/dev/deploy", {
                            method: "POST",
                            body: JSON.stringify({ project: selectedProject }),
                          });
                          setTerminalOutput("Deployment triggered. Check Render dashboard.");
                        } catch { /* best effort */ }
                        finally { setLoading(""); }
                      }}
                    >
                      {loading === "deploy" ? <Loader2 className="w-3 h-3 animate-spin mr-2" /> : <Package className="w-3 h-3 mr-2" />}
                      Deploy to Render
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </Layout>
  );
}
