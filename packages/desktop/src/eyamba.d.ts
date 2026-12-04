export interface EyambaBridge {
  info(): Promise<{ serverUrl: string; uiUrl: string; dev: boolean; hostToken: string; dataDir: string; platform: string; versions: Record<string, string> }>;
  displays(): Promise<{ id: string; label: string; bounds: { x: number; y: number; width: number; height: number }; scaleFactor: number; internal: boolean; primary: boolean }[]>;
  identifyDisplays(): Promise<boolean>;
  chooseDirectory(): Promise<string | null>;
  chooseFiles(filters?: { name: string; extensions: string[] }[]): Promise<string[]>;
  openPath(p: string): Promise<string>;
  showInFolder(p: string): Promise<boolean>;
  openExternal(url: string): Promise<boolean>;
  outputs(): Promise<string[]>;
}
declare global { interface Window { eyamba?: EyambaBridge } }
export {};
