// githubSearch.ts
interface Repository {
  url: string;
  name: string;
  description: string;
  category: string;
  score: number;
  language?: string;
  topics?: string[];
}

interface SearchResults {
  results: Repository[];
  error?: string;
}

class GitHubSearch {
  private repositories: Repository[] = [];
  private categories: string[] = [];

  constructor() {
    // Initialize repositories and categories
    this.initRepositories();
    this.initCategories();
  }

  private initRepositories(): void {
    // Simulate loading repositories from a data source
    // In a real application, this data would be loaded from a file or API
    const repositories: Repository[] = [
      {
        url: "https://github.com/taishi-i/awesome-ChatGPT-repositories",
        name: "Awesome ChatGPT Repositories",
        description: "A curated list of open source GitHub repositories related to ChatGPT",
        category: "Awesome-lists",
        score: 8,
      },
      {
        url: "https://github.com/dong90/oh-my-taiyiforge",
        name: "Oh My Taiyiforge",
        description: "AI workflow automation plugin for intelligent code generation with Claude/Codex",
        category: "Browser-extensions",
        score: 6,
      },
      {
        url: "https://github.com/explyt/explyt",
        name: "Explyt",
        description: "AI agent for JetBrains IDEs: debugger, refactorings, and symbol navigation via IDE — fewer tokens, more precision",
        category: "Browser-extensions",
        score: 7,
      },
    ];

    this.repositories = repositories;
  }

  private initCategories(): void {
    // Simulate loading categories from a data source
    // In a real application, this data would be loaded from a file or API
    const categories: string[] = [
      "Awesome-lists",
      "Prompts",
      "Chatbots",
      "Browser-extensions",
      "CLIs",
      "Reimplementations",
      "Tutorials",
      "NLP",
      "Langchain",
      "Unity",
      "Openai",
      "Others",
    ];

    this.categories = categories;
  }

  public search(query: string): SearchResults {
    try {
      const results: Repository[] = [];

      // Split the query into keywords
      const keywords: string[] = query.split(" ");

      // Search for repositories matching the query
      for (const repository of this.repositories) {
        for (const keyword of keywords) {
          if (
            repository.name.toLowerCase().includes(keyword.toLowerCase()) ||
            repository.description.toLowerCase().includes(keyword.toLowerCase()) ||
            repository.category.toLowerCase().includes(keyword.toLowerCase())
          ) {
            results.push(repository);
            break;
          }
        }
      }

      // Filter results by category if specified
      if (keywords.includes("category:")) {
        const category: string = keywords.find((keyword) => keyword.startsWith("category:"))?.split(":")[1];
        if (category) {
          results = results.filter((repository) => repository.category.toLowerCase() === category.toLowerCase());
        }
      }

      // Filter results by language if specified
      if (keywords.includes("language:")) {
        const language: string = keywords.find((keyword) => keyword.startsWith("language:"))?.split(":")[1];
        if (language) {
          results = results.filter((repository) => repository.language?.toLowerCase() === language.toLowerCase());
        }
      }

      return { results };
    } catch (error) {
      return { error: error.message };
    }
  }

  public listCategories(): string[] {
    return this.categories;
  }
}

export function main(query: string): SearchResults {
  const githubSearch: GitHubSearch = new GitHubSearch();
  return githubSearch.search(query);
}
