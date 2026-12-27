export interface WorkspaceLanguage {
  id: number;
  name: string;
  slug: string;
}

export interface WorkspaceCodeTemplate {
  language: WorkspaceLanguage;
  starterCode: string;
}
