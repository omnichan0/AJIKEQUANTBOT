import { eq, desc, and, ilike, or } from "drizzle-orm";
import { db } from "@workspace/db";
import { projectsTable, projectEditsTable } from "@workspace/db";
import type { User } from "@workspace/db";

export interface ProjectFile {
  path: string;
  content: string;
  language?: string;
}

export interface Project {
  id: number;
  userId: number;
  name: string;
  category: string;
  type: "text" | "zip";
  content: string | null;
  files: ProjectFile[] | null;
  tags: string | null;
  starred: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// ── Create a project ──────────────────────────────────────────────────────────
export async function createProject(
  userId: number,
  name: string,
  category: string,
  type: "text" | "zip",
  content?: string,
  files?: ProjectFile[],
  tags?: string,
): Promise<Project> {
  const [row] = await db.insert(projectsTable).values({
    userId,
    name,
    category,
    type,
    content: content ?? null,
    files: files ?? null,
    tags: tags ?? null,
    starred: false,
  }).returning();
  return row as unknown as Project;
}

// ── Get a single project ──────────────────────────────────────────────────────
export async function getProject(userId: number, projectId: number): Promise<Project | null> {
  const [row] = await db
    .select()
    .from(projectsTable)
    .where(and(eq(projectsTable.id, projectId), eq(projectsTable.userId, userId)))
    .limit(1);
  return (row as unknown as Project) ?? null;
}

// ── List all projects for a user ───────────────────────────────────────────────
export async function listProjects(userId: number, category?: string): Promise<Project[]> {
  const query = db
    .select()
    .from(projectsTable)
    .where(eq(projectsTable.userId, userId))
    .orderBy(desc(projectsTable.updatedAt));

  if (category) {
    return await db
      .select()
      .from(projectsTable)
      .where(and(eq(projectsTable.userId, userId), eq(projectsTable.category, category)))
      .orderBy(desc(projectsTable.updatedAt)) as unknown as Project[];
  }
  return await query as unknown as Project[];
}

// ── Update a project ──────────────────────────────────────────────────────────
export async function updateProject(
  userId: number,
  projectId: number,
  updates: Partial<Pick<Project, "name" | "content" | "files" | "tags" | "starred" | "category">>,
): Promise<Project | null> {
  const [row] = await db
    .update(projectsTable)
    .set({ ...updates, updatedAt: new Date() })
    .where(and(eq(projectsTable.id, projectId), eq(projectsTable.userId, userId)))
    .returning();
  return (row as unknown as Project) ?? null;
}

// ── Delete a project ───────────────────────────────────────────────────────────
export async function deleteProject(userId: number, projectId: number): Promise<void> {
  await db
    .delete(projectsTable)
    .where(and(eq(projectsTable.id, projectId), eq(projectsTable.userId, userId)));
}

// ── Search projects by name or tags ───────────────────────────────────────────
export async function searchProjects(userId: number, query: string): Promise<Project[]> {
  return await db
    .select()
    .from(projectsTable)
    .where(
      and(
        eq(projectsTable.userId, userId),
        or(ilike(projectsTable.name, `%${query}%`), ilike(projectsTable.tags, `%${query}%`))
      )
    )
    .orderBy(desc(projectsTable.updatedAt)) as unknown as Project[];
}

// ── Record an edit ────────────────────────────────────────────────────────────
export async function recordEdit(
  projectId: number,
  editedBy: "ajike" | "user",
  instruction: string,
  filePath: string | null,
  changeSummary: string,
  beforeContent: string | null,
  afterContent: string | null,
): Promise<void> {
  await db.insert(projectEditsTable).values({
    projectId,
    editedBy,
    instruction,
    filePath,
    changeSummary,
    beforeContent,
    afterContent,
  });
}

// ── Get edit history for a project ────────────────────────────────────────────
export async function getEditHistory(projectId: number): Promise<Array<{
  id: number;
  editedBy: string;
  instruction: string | null;
  filePath: string | null;
  changeSummary: string | null;
  createdAt: Date;
}>> {
  return await db
    .select({
      id: projectEditsTable.id,
      editedBy: projectEditsTable.editedBy,
      instruction: projectEditsTable.instruction,
      filePath: projectEditsTable.filePath,
      changeSummary: projectEditsTable.changeSummary,
      createdAt: projectEditsTable.createdAt,
    })
    .from(projectEditsTable)
    .where(eq(projectEditsTable.projectId, projectId))
    .orderBy(desc(projectEditsTable.id)) as unknown as Array<{
      id: number;
      editedBy: string;
      instruction: string | null;
      filePath: string | null;
      changeSummary: string | null;
      createdAt: Date;
    }>;
}

// ─<arg_value> Update a single file in a zip project ───────────────────────────────────────
export async function updateProjectFile(
  userId: number,
  projectId: number,
  filePath: string,
  newContent: string,
): Promise<Project | null> {
  const project = await getProject(userId, projectId);
  if (!project || !project.files) return null;

  const files = project.files as ProjectFile[];
  const idx = files.findIndex((f) => f.path === filePath);
  if (idx === -1) return null;

  const beforeContent = files[idx]!.content;
  files[idx]!.content = newContent;

  return await updateProject(userId, projectId, { files });
}

// ─<arg_value> Add a new file to a zip project ────────────────────────────────────────────
export async function addProjectFile(
  userId: number,
  projectId: number,
  filePath: string,
  content: string,
  language?: string,
): Promise<Project | null> {
  const project = await getProject(userId, projectId);
  if (!project) return null;

  const files = (project.files as ProjectFile[]) || [];
  files.push({ path: filePath, content, language });

  return await updateProject(userId, projectId, { files });
}

// ── Suggest improvements for a project ────────────────────────────────────────
export function generateSuggestions(project: Project): string[] {
  const suggestions: string[] = [];

  if (project.type === "text" && project.content) {
    const wordCount = project.content.split(/\s+/).length;
    if (wordCount < 500) suggestions.push("Expand the content — this feels too short for the category.");
    if (!project.content.includes("\n\n")) suggestions.push("Add paragraph breaks for better readability.");
    if (project.category === "screenplay" && !project.content.match(/^(INT|EXT)\./m)) {
      suggestions.push("Add proper scene headings (INT./EXT. LOCATION — TIME).");
    }
    if (project.category === "essay" && !project.content.toLowerCase().includes("however")) {
      suggestions.push("Add a counterargument section to strengthen the thesis.");
    }
    if (project.category === "research" && !project.content.toLowerCase().includes("references")) {
      suggestions.push("Add a references section with citations.");
    }
    if (project.category === "textbook" && !project.content.toLowerCase().includes("exercise")) {
      suggestions.push("Add exercises at the end of each section.");
    }
  }

  if (project.type === "zip" && project.files) {
    const files = project.files as ProjectFile[];
    if (files.length < 3) suggestions.push("Add more files to make this a complete project.");
    const hasReadme = files.some((f) => f.path.toLowerCase().includes("readme"));
    if (!hasReadme) suggestions.push("Add a README.md with setup instructions.");
    const hasTests = files.some((f) => f.path.toLowerCase().includes("test") || f.path.toLowerCase().includes("spec"));
    if (!hasTests) suggestions.push("Add test files to validate the code.");
    if (!hasReadme && files.length > 5) suggestions.push("Organize files into folders (src/, config/, etc.).");
  }

  if (suggestions.length === 0) {
    suggestions.push("This looks solid. Ask AJIKE to review it for edge cases.");
    suggestions.push("Ask AJIKE to add more detail or examples.");
  }

  return suggestions;
}
