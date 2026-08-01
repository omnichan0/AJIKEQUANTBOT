import { useEffect, useState, useCallback } from "react";
// Inline API helpers (same pattern as chat/longform pages)
function getInitData() {
  return window.Telegram?.WebApp?.initData ?? "";
}

async function apiGet(path: string): Promise<any> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    headers: { "x-telegram-init-data": getInitData() },
  });
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  return res.json();
}

async function apiPost(path: string, body: unknown): Promise<any> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-telegram-init-data": getInitData() },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  return res.json();
}

async function apiPut(path: string, body: unknown): Promise<any> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "x-telegram-init-data": getInitData() },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  return res.json();
}

async function apiDel(path: string): Promise<any> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    method: "DELETE",
    headers: { "x-telegram-init-data": getInitData() },
  });
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  return res.json();
}

// Wrapper object to match api.get/post/put/del pattern
const api = {
  get: apiGet,
  post: apiPost,
  put: apiPut,
  del: apiDel,
};

interface ProjectFile {
  path: string;
  content: string;
  language?: string;
}

interface ProjectListItem {
  id: number;
  name: string;
  category: string;
  type: "text" | "zip";
  tags: string | null;
  starred: boolean;
  createdAt: string;
  updatedAt: string;
  fileCount: number;
  wordCount: number;
}

interface ProjectFull extends ProjectListItem {
  content: string | null;
  files: ProjectFile[] | null;
}

const CATEGORIES = [
  { id: "movie", label: "🎬 Movie / Screenplay", type: "text", formats: ["pdf", "docx", "txt", "md", "html"] },
  { id: "novel", label: "📖 Novel / Story", type: "text", formats: ["pdf", "docx", "txt", "md", "html"] },
  { id: "essay", label: "📝 Essay / Article", type: "text", formats: ["pdf", "docx", "txt", "md", "html"] },
  { id: "textbook", label: "📚 Textbook / Guide", type: "text", formats: ["pdf", "docx", "txt", "md", "html"] },
  { id: "business", label: "📊 Business Plan", type: "text", formats: ["pdf", "docx", "excel", "txt", "md"] },
  { id: "syllabus", label: "🎓 Syllabus / Course", type: "text", formats: ["pdf", "docx", "txt", "md", "html"] },
  { id: "research", label: "🔬 Research Paper", type: "text", formats: ["pdf", "docx", "txt", "md", "html"] },
  { id: "coding", label: "💻 Code Project (ZIP)", type: "zip", formats: ["zip"] },
];

const FORMAT_LABELS: Record<string, string> = {
  pdf: "📄 PDF",
  docx: "📘 Word (.docx)",
  doc: "📄 Word (.doc)",
  excel: "📗 Excel",
  txt: "📃 Text (.txt)",
  md: "📝 Markdown (.md)",
  html: "🌐 HTML",
  zip: "💾 ZIP Package",
};

export default function ProjectsPage() {
  const [view, setView] = useState<"list" | "create" | "reader" | "files">("list");
  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [selectedProject, setSelectedProject] = useState<ProjectFull | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterCat, setFilterCat] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [showDownloadMenu, setShowDownloadMenu] = useState<number | null>(null);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [editInstruction, setEditInstruction] = useState("");
  const [editing, setEditing] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);

  // Create form state
  const [createForm, setCreateForm] = useState({
    name: "",
    category: "essay",
    instruction: "",
  });
  const [generating, setGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState("");

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/miniapp/projects${filterCat ? `?category=${filterCat}` : ""}`);
      setProjects(res.projects as ProjectListItem[]);
    } catch {
      // ignore
    }
    setLoading(false);
  }, [filterCat]);

  useEffect(() => { loadProjects(); }, [loadProjects]);

  // Open a project
  const openProject = async (id: number) => {
    try {
      const res = await api.get(`/miniapp/projects/${id}`);
      setSelectedProject(res.project as ProjectFull);
      setSuggestions(res.suggestions as string[]);
      if ((res.project as ProjectFull).type === "zip") {
        setView("files");
        const files = (res.project as ProjectFull).files as ProjectFile[];
        if (files && files.length > 0) setSelectedFile(files[0]!.path);
      } else {
        setView("reader");
      }
    } catch {
      // ignore
    }
  };

  // Download in format
  const downloadProject = async (id: number, format: string) => {
    setShowDownloadMenu(null);
    const token = window.Telegram?.WebApp?.initData || "";
    const url = `/api/miniapp/projects/${id}/download?format=${format}`;
    // Use fetch with auth header
    const res = await fetch(url, {
      headers: { "X-Telegram-Web-App-Data": token },
    });
    const blob = await res.blob();
    const project = projects.find(p => p.id === id);
    const safeName = (project?.name || "project").replace(/[^a-zA-Z0-9-_]/g, "_");
    const ext = format === "excel" ? "xls" : format === "word" ? "doc" : format;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${safeName}.${ext}`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // Star/unstar
  const toggleStar = async (id: number, starred: boolean) => {
    try {
      await api.put(`/miniapp/projects/${id}`, { starred: !starred });
      setProjects(prev => prev.map(p => p.id === id ? { ...p, starred: !starred } : p));
    } catch {
      // ignore
    }
  };

  // Delete
  const deleteProject = async (id: number) => {
    if (!confirm("Delete this project? This cannot be undone.")) return;
    try {
      await api.del(`/miniapp/projects/${id}`);
      setProjects(prev => prev.filter(p => p.id !== id));
    } catch {
      // ignore
    }
  };

  // Generate new project via AJIKE
  const generateProject = async () => {
    if (!createForm.name || !createForm.instruction) return;
    setGenerating(true);
    setGenProgress("AJIKE is generating your project...");
    try {
      // First, call the chat endpoint to get AJIKE to generate content
      const cat = CATEGORIES.find(c => c.id === createForm.category);
      const prompt = `Create a ${cat?.label} titled "${createForm.name}". ${createForm.instruction}. Write the complete content now.`;

      const res = await api.post("/miniapp/chat", { message: prompt });
      const generatedContent = res.reply || res.response || "";

      // Save as project
      const projectRes = await api.post("/miniapp/projects", {
        name: createForm.name,
        category: createForm.category,
        type: cat?.type || "text",
        content: cat?.type === "text" ? generatedContent : undefined,
        files: cat?.type === "zip" ? [{ path: "README.md", content: generatedContent, language: "markdown" }] : undefined,
      });

      setGenProgress("Done! Project saved to your library.");
      setTimeout(() => {
        setGenerating(false);
        setGenProgress("");
        setCreateForm({ name: "", category: "essay", instruction: "" });
        loadProjects();
        setView("list");
      }, 1500);
    } catch {
      setGenProgress("Error generating. Please try again.");
      setTimeout(() => { setGenerating(false); setGenProgress(""); }, 2000);
    }
  };

  // AJIKE edits project
  const ajikeEdit = async () => {
    if (!editInstruction || !selectedProject) return;
    setEditing(true);
    try {
      const res = await api.post(`/miniapp/projects/${selectedProject.id}/edit`, {
        instruction: editInstruction,
        filePath: selectedFile,
      });
      if (res.project) {
        setSelectedProject(res.project);
        setEditInstruction("");
        // Reload suggestions
        const sugRes = await api.get(`/miniapp/projects/${selectedProject.id}/suggestions`);
        setSuggestions(sugRes.suggestions || []);
      }
    } catch {
      // ignore
    }
    setEditing(false);
  };

  // Render file content
  const currentFile = selectedProject?.type === "zip" && selectedProject.files
    ? (selectedProject.files as ProjectFile[]).find(f => f.path === selectedFile)
    : null;

  return (
    <div className="space-y-4 pb-20">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Projects</h1>
          <p className="text-sm text-zinc-400">Generate, read, edit & download</p>
        </div>
        <button
          onClick={() => setView("create")}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700"
        >
          + New Project
        </button>
      </div>

      {/* LIST VIEW */}
      {view === "list" && (
        <div className="space-y-4">
          {/* Category filter */}
          <div className="flex gap-2 overflow-x-auto pb-2">
            <button
              onClick={() => setFilterCat("")}
              className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap ${
                !filterCat ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-300"
              }`}
            >
              All
            </button>
            {CATEGORIES.map(cat => (
              <button
                key={cat.id}
                onClick={() => setFilterCat(cat.id)}
                className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap ${
                  filterCat === cat.id ? "bg-blue-600 text-white" : "bg-zinc-800 text-zinc-300"
                }`}
              >
                {cat.label.split(" ")[0]}
              </button>
            ))}
          </div>

          {/* Search */}
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search projects..."
            className="w-full px-4 py-2 bg-zinc-800 rounded-lg text-sm border border-zinc-700 focus:border-blue-500 outline-none"
          />

          {loading ? (
            <div className="text-center py-8 text-zinc-400">Loading projects...</div>
          ) : projects.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-zinc-400 mb-4">No projects yet.</p>
              <button
                onClick={() => setView("create")}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm"
              >
                Create your first project
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {projects
                .filter(p => !searchQuery || p.name.toLowerCase().includes(searchQuery.toLowerCase()))
                .map(project => {
                  const cat = CATEGORIES.find(c => c.id === project.category);
                  return (
                    <div
                      key={project.id}
                      className="bg-zinc-900 border border-zinc-800 rounded-lg p-4 hover:border-zinc-700 transition-colors"
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex-1 cursor-pointer" onClick={() => openProject(project.id)}>
                          <div className="flex items-center gap-2">
                            <span className="text-lg">{cat?.label.split(" ")[0]}</span>
                            <h3 className="font-medium text-white">{project.name}</h3>
                            {project.starred && <span className="text-yellow-500">★</span>}
                          </div>
                          <div className="flex items-center gap-3 mt-1 text-xs text-zinc-400">
                            <span>{project.category}</span>
                            <span>{project.type === "zip" ? `${project.fileCount} files` : `${project.wordCount} words`}</span>
                            <span>{new Date(project.updatedAt).toLocaleDateString()}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          {/* Star */}
                          <button
                            onClick={() => toggleStar(project.id, project.starred)}
                            className="p-1.5 hover:bg-zinc-800 rounded text-zinc-400 hover:text-yellow-500"
                            title="Star"
                          >
                            {project.starred ? "★" : "☆"}
                          </button>
                          {/* Download */}
                          <div className="relative">
                            <button
                              onClick={() => setShowDownloadMenu(showDownloadMenu === project.id ? null : project.id)}
                              className="p-1.5 hover:bg-zinc-800 rounded text-zinc-400 hover:text-blue-400"
                              title="Download"
                            >
                              ⬇
                            </button>
                            {showDownloadMenu === project.id && (
                              <div className="absolute right-0 top-8 z-10 bg-zinc-800 border border-zinc-700 rounded-lg shadow-xl py-1 min-w-[160px]">
                                {(cat?.formats || ["txt"]).map(fmt => (
                                  <button
                                    key={fmt}
                                    onClick={() => downloadProject(project.id, fmt)}
                                    className="w-full text-left px-4 py-2 text-sm hover:bg-zinc-700 text-white"
                                  >
                                    {FORMAT_LABELS[fmt] || fmt}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          {/* Delete */}
                          <button
                            onClick={() => deleteProject(project.id)}
                            className="p-1.5 hover:bg-zinc-800 rounded text-zinc-400 hover:text-red-400"
                            title="Delete"
                          >
                            🗑
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* CREATE VIEW */}
      {view === "create" && (
        <div className="space-y-4 max-w-md mx-auto">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold">New Project</h2>
            <button onClick={() => setView("list")} className="text-zinc-400 hover:text-white">
              ← Back
            </button>
          </div>

          {/* Category picker */}
          <div>
            <label className="text-sm text-zinc-400 mb-2 block">Category</label>
            <div className="grid grid-cols-2 gap-2">
              {CATEGORIES.map(cat => (
                <button
                  key={cat.id}
                  onClick={() => setCreateForm({ ...createForm, category: cat.id })}
                  className={`px-3 py-3 rounded-lg text-sm text-left ${
                    createForm.category === cat.id
                      ? "bg-blue-600 text-white border-2 border-blue-500"
                      : "bg-zinc-800 text-zinc-300 border-2 border-transparent"
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* Name */}
          <div>
            <label className="text-sm text-zinc-400 mb-2 block">Project Name</label>
            <input
              type="text"
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              placeholder="My Movie Script"
              className="w-full px-4 py-2 bg-zinc-800 rounded-lg text-sm border border-zinc-700 focus:border-blue-500 outline-none"
            />
          </div>

          {/* Instruction */}
          <div>
            <label className="text-sm text-zinc-400 mb-2 block">Describe what you want AJIKE to write</label>
            <textarea
              value={createForm.instruction}
              onChange={(e) => setCreateForm({ ...createForm, instruction: e.target.value })}
              placeholder="A sci-fi thriller about AI consciousness, 3 acts, 120 pages..."
              rows={4}
              className="w-full px-4 py-2 bg-zinc-800 rounded-lg text-sm border border-zinc-700 focus:border-blue-500 outline-none resize-none"
            />
          </div>

          {/* Download formats preview */}
          <div>
            <label className="text-sm text-zinc-400 mb-2 block">Available download formats</label>
            <div className="flex flex-wrap gap-2">
              {(CATEGORIES.find(c => c.id === createForm.category)?.formats || []).map(fmt => (
                <span key={fmt} className="px-2 py-1 bg-zinc-800 rounded text-xs text-zinc-300">
                  {FORMAT_LABELS[fmt] || fmt}
                </span>
              ))}
            </div>
          </div>

          {generating ? (
            <div className="text-center py-8">
              <div className="animate-pulse text-blue-400 text-lg mb-2">{genProgress}</div>
              <div className="text-sm text-zinc-400">AJIKE is writing...</div>
            </div>
          ) : (
            <button
              onClick={generateProject}
              disabled={!createForm.name || !createForm.instruction}
              className="w-full px-4 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Generate Project
            </button>
          )}
        </div>
      )}

      {/* READER VIEW (text projects) */}
      {view === "reader" && selectedProject && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <button onClick={() => setView("list")} className="text-zinc-400 hover:text-white">
              ← Library
            </button>
            <div className="flex items-center gap-2">
              <div className="relative">
                <button
                  onClick={() => setShowDownloadMenu(showDownloadMenu === selectedProject.id ? null : selectedProject.id)}
                  className="px-3 py-1.5 bg-zinc-800 rounded-lg text-sm text-white hover:bg-zinc-700"
                >
                  ⬇ Download
                </button>
                {showDownloadMenu === selectedProject.id && (
                  <div className="absolute right-0 top-9 z-10 bg-zinc-800 border border-zinc-700 rounded-lg shadow-xl py-1 min-w-[160px]">
                    {(CATEGORIES.find(c => c.id === selectedProject.category)?.formats || ["txt"]).map(fmt => (
                      <button
                        key={fmt}
                        onClick={() => downloadProject(selectedProject.id, fmt)}
                        className="w-full text-left px-4 py-2 text-sm hover:bg-zinc-700 text-white"
                      >
                        {FORMAT_LABELS[fmt] || fmt}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-6">
            <h2 className="text-xl font-bold mb-1">{selectedProject.name}</h2>
            <p className="text-xs text-zinc-400 mb-4">
              {selectedProject.category} · {selectedProject.wordCount} words · Updated {new Date(selectedProject.updatedAt).toLocaleDateString()}
            </p>
            <div className="prose prose-invert max-w-none whitespace-pre-wrap text-sm leading-relaxed text-zinc-200">
              {selectedProject.content || "No content available."}
            </div>
          </div>

          {/* Suggestions */}
          {suggestions.length > 0 && (
            <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4">
              <h3 className="text-sm font-medium text-zinc-300 mb-2">💡 AJIKE Suggestions</h3>
              <div className="space-y-1">
                {suggestions.map((s, i) => (
                  <div key={i} className="text-xs text-zinc-400">• {s}</div>
                ))}
              </div>
            </div>
          )}

          {/* AJIKE Edit */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4">
            <h3 className="text-sm font-medium text-zinc-300 mb-2">Ask AJIKE to edit this</h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={editInstruction}
                onChange={(e) => setEditInstruction(e.target.value)}
                placeholder="Add a twist ending, expand chapter 3..."
                className="flex-1 px-3 py-2 bg-zinc-800 rounded-lg text-sm border border-zinc-700 focus:border-blue-500 outline-none"
                onKeyDown={(e) => { if (e.key === "Enter" && !editing) ajikeEdit(); }}
              />
              <button
                onClick={ajikeEdit}
                disabled={editing || !editInstruction}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm disabled:opacity-50"
              >
                {editing ? "Editing..." : "Edit"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FILES VIEW (zip/code projects) */}
      {view === "files" && selectedProject && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <button onClick={() => setView("list")} className="text-zinc-400 hover:text-white">
              ← Library
            </button>
            <button
              onClick={() => downloadProject(selectedProject.id, "zip")}
              className="px-3 py-1.5 bg-zinc-800 rounded-lg text-sm text-white hover:bg-zinc-700"
            >
              💾 Download ZIP
            </button>
          </div>

          <h2 className="text-xl font-bold">{selectedProject.name}</h2>

          <div className="flex gap-4">
            {/* File tree */}
            <div className="w-48 bg-zinc-900 border border-zinc-800 rounded-lg p-2 max-h-[60vh] overflow-y-auto">
              <div className="text-xs text-zinc-500 mb-2 px-2">FILES</div>
              {(selectedProject.files as ProjectFile[])?.map(file => (
                <button
                  key={file.path}
                  onClick={() => setSelectedFile(file.path)}
                  className={`w-full text-left px-2 py-1.5 rounded text-xs truncate ${
                    selectedFile === file.path ? "bg-blue-600 text-white" : "text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  {file.path}
                </button>
              ))}
            </div>

            {/* File content */}
            <div className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg p-4 max-h-[60vh] overflow-y-auto">
              {currentFile ? (
                <div>
                  <div className="text-xs text-zinc-400 mb-2">{currentFile.path}</div>
                  <pre className="text-xs text-zinc-200 whitespace-pre-wrap font-mono">
                    {currentFile.content}
                  </pre>
                </div>
              ) : (
                <div className="text-zinc-400 text-sm">Select a file to view</div>
              )}
            </div>
          </div>

          {/* AJIKE Edit for files */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4">
            <h3 className="text-sm font-medium text-zinc-300 mb-2">
              Ask AJIKE to edit {selectedFile || "this project"}
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={editInstruction}
                onChange={(e) => setEditInstruction(e.target.value)}
                placeholder="Add error handling, refactor this function..."
                className="flex-1 px-3 py-2 bg-zinc-800 rounded-lg text-sm border border-zinc-700 focus:border-blue-500 outline-none"
                onKeyDown={(e) => { if (e.key === "Enter" && !editing) ajikeEdit(); }}
              />
              <button
                onClick={ajikeEdit}
                disabled={editing || !editInstruction}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm disabled:opacity-50"
              >
                {editing ? "Editing..." : "Edit"}
              </button>
            </div>
          </div>

          {/* Suggestions */}
          {suggestions.length > 0 && (
            <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4">
              <h3 className="text-sm font-medium text-zinc-300 mb-2">💡 AJIKE Suggestions</h3>
              <div className="space-y-1">
                {suggestions.map((s, i) => (
                  <div key={i} className="text-xs text-zinc-400">• {s}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
