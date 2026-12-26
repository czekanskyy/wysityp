import {
  commands,
  type HeldPicture,
  type MathFormula,
  type MoveStep,
  type PagePatch_Serialize,
  type PagePictures_Serialize,
  type PagePlace,
  type SettingChange,
  type SourceRange,
  type TypesetResult_Serialize,
} from "../bindings";

type SpectaResult<T> =
  { status: "ok"; data: T } | { status: "error"; error: string };

function unwrap<T>(value: T | SpectaResult<T>): T {
  if (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    ((value as SpectaResult<T>).status === "ok" ||
      (value as SpectaResult<T>).status === "error")
  ) {
    const result = value as SpectaResult<T>;
    if (result.status === "error") throw new Error(result.error);
    return result.data;
  }
  return value as T;
}

type Patched<T> = Omit<T, "patches"> & {
  patches: (PagePatch_Serialize & {
    pixels: Uint8ClampedArray<ArrayBuffer>;
  })[];
};

/**
 * Read a binary answer: the length of the header, the header as JSON, then the
 * RGBA pixels of its patches one after another.
 */
function pixelAnswer<T extends { patches: PagePatch_Serialize[] }>(
  buffer: ArrayBuffer,
): Patched<T> {
  const length = new DataView(buffer).getUint32(0, true);
  const json = new Uint8Array(buffer, 4, length);
  const header = JSON.parse(new TextDecoder().decode(json)) as T;
  let at = 4 + length;
  const patches = header.patches.map((patch) => {
    const size = patch.width * patch.height * 4;
    const pixels = new Uint8ClampedArray(buffer, at, size);
    at += size;
    return { ...patch, pixels };
  });
  return { ...header, patches };
}

export const api = {
  async openWorkspace() {
    return unwrap(await commands.openWorkspace());
  },
  async listRecentFolders() {
    return unwrap(await commands.listRecentFolders());
  },
  async openRecentFolder(index: number) {
    return unwrap(await commands.openRecentFolder(index));
  },
  async listTree() {
    return unwrap(await commands.listTree());
  },
  async closeWorkspace() {
    unwrap(await commands.closeWorkspace());
  },
  async listDrafts() {
    return unwrap(await commands.listDrafts());
  },
  async noteFullPath(path: string) {
    return unwrap(await commands.noteFullPath(path));
  },
  async createNote(parent: string, name: string) {
    return unwrap(await commands.createNote(parent, name));
  },
  async createBlankNote(parent: string) {
    return unwrap(await commands.createBlankNote(parent));
  },
  async createFolder(parent: string, name: string) {
    return unwrap(await commands.createFolder(parent, name));
  },
  async renameEntry(from: string, to: string) {
    return unwrap(await commands.renameEntry(from, to));
  },
  async deleteEntry(path: string) {
    return unwrap(await commands.deleteEntry(path));
  },
  async duplicateNote(path: string) {
    return unwrap(await commands.duplicateNote(path));
  },
  async revealInExplorer(path: string) {
    unwrap(await commands.revealInExplorer(path));
  },
  async listNotes() {
    return unwrap(await commands.listNotes());
  },
  async searchNotes(query: string) {
    return unwrap(await commands.searchNotes(query));
  },
  async listRecentNotes() {
    return unwrap(await commands.listRecentNotes());
  },
  async createFromTemplate(parent: string, kind: string, name: string) {
    return unwrap(await commands.createFromTemplate(parent, kind, name));
  },
  async listTemplates() {
    return unwrap(await commands.listTemplates());
  },
  async copyShippedTemplate(name: string) {
    return unwrap(await commands.copyShippedTemplate(name));
  },
  async openTemplate(name: string) {
    return unwrap(await commands.openTemplate(name));
  },
  async saveTemplate(name: string, text: string, force: boolean) {
    return unwrap(await commands.saveTemplate(name, text, force));
  },
  async templateChangedOnDisk(name: string) {
    return unwrap(await commands.templateChangedOnDisk(name));
  },
  async saveNoteImage(path: string, fileName: string, bytes: number[]) {
    return unwrap(await commands.saveNoteImage(path, fileName, bytes));
  },
  async openNote(path: string) {
    return unwrap(await commands.openNote(path));
  },
  async createSampleNote() {
    return unwrap(await commands.createSampleNote());
  },
  async saveNote(path: string, text: string, force: boolean) {
    return unwrap(await commands.saveNote(path, text, force));
  },
  async noteChangedOnDisk(path: string) {
    return unwrap(await commands.noteChangedOnDisk(path));
  },
  async renderNote(path: string, source: string, revision: number) {
    return unwrap(await commands.renderNote(path, source, revision));
  },
  async typesetNote(
    path: string,
    source: string,
    revision: number,
    caret: number | null,
    held: HeldPicture[],
    first: number,
    last: number,
    density: number,
    near: PagePlace | null,
    settled: boolean,
  ) {
    return pixelAnswer<TypesetResult_Serialize>(
      unwrap(
        await commands.typesetNote(
          path,
          source,
          revision,
          caret,
          held,
          first,
          last,
          density,
          { near, settled },
        ),
      ),
    );
  },
  async pagePixels(revision: number, pages: number[], density: number) {
    return pixelAnswer<PagePictures_Serialize>(
      unwrap(await commands.pagePixels(revision, pages, density)),
    );
  },
  async pageHit(revision: number, page: number, x: number, y: number) {
    return unwrap(await commands.pageHit(revision, page, x, y));
  },
  async pageCaret(revision: number, offset: number, near: PagePlace | null) {
    return unwrap(await commands.pageCaret(revision, offset, near));
  },
  async pageMove(
    revision: number,
    offset: number,
    step: MoveStep,
    x: number | null,
    near: PagePlace | null,
  ) {
    return unwrap(await commands.pageMove(revision, offset, step, x, near));
  },
  async pageRects(
    revision: number,
    ranges: SourceRange[],
    first: number,
    last: number,
  ) {
    return unwrap(await commands.pageRects(revision, ranges, first, last));
  },
  async exportPdf(path: string, source: string) {
    return unwrap(await commands.exportPdf(path, source));
  },
  async renderMath(path: string, preamble: string, formulas: MathFormula[]) {
    return unwrap(await commands.renderMath(path, preamble, formulas));
  },
  async readNoteImage(path: string, imagePath: string) {
    return unwrap(await commands.readNoteImage(path, imagePath));
  },
  async listNoteImages(path: string) {
    return unwrap(await commands.listNoteImages(path));
  },
  async pickNoteImage(path: string) {
    return unwrap(await commands.pickNoteImage(path));
  },
  async openLink(url: string) {
    return unwrap(await commands.openLink(url));
  },
  async getSettings() {
    return unwrap(await commands.getSettings());
  },
  async setLocale(locale: string) {
    return unwrap(await commands.setLocale(locale));
  },
  async setTheme(theme: string) {
    return unwrap(await commands.setTheme(theme));
  },
  async setPageColor(pageColor: string) {
    return unwrap(await commands.setPageColor(pageColor));
  },
  async setSetting(change: SettingChange) {
    return unwrap(await commands.setSetting(change));
  },
  async listPackages() {
    return unwrap(await commands.listPackages());
  },
  async clearPackageCache() {
    return unwrap(await commands.clearPackageCache());
  },
  async listSymbols() {
    return unwrap(await commands.listSymbols());
  },
  async listTypstCompletions() {
    return unwrap(await commands.listTypstCompletions());
  },
  async indexNoteRefs(path: string, source: string) {
    return unwrap(await commands.indexNoteRefs(path, source));
  },
  async indexWorkspaceRefs() {
    return unwrap(await commands.indexWorkspaceRefs());
  },
  async checkSpelling(source: string) {
    return unwrap(await commands.checkSpelling(source));
  },
  async suggestSpelling(word: string, locale: string) {
    return unwrap(await commands.suggestSpelling(word, locale));
  },
  async listDictionary() {
    return unwrap(await commands.listDictionary());
  },
  async addDictionaryWord(word: string) {
    return unwrap(await commands.addDictionaryWord(word));
  },
  async removeDictionaryWord(word: string) {
    return unwrap(await commands.removeDictionaryWord(word));
  },
  async listRecentSymbols() {
    return unwrap(await commands.listRecentSymbols());
  },
  async recordRecentSymbol(name: string) {
    return unwrap(await commands.recordRecentSymbol(name));
  },
  async chooseDraftsDir() {
    return unwrap(await commands.chooseDraftsDir());
  },
  async readSettingsFile() {
    return unwrap(await commands.readSettingsFile());
  },
  async setKeys(keys: Record<string, string>) {
    return unwrap(await commands.setKeys(keys));
  },
  async setFonts(sourceFont: string, renderFont: string) {
    return unwrap(await commands.setFonts(sourceFont, renderFont));
  },
  async createDraft() {
    return unwrap(await commands.createDraft());
  },
  async openLooseFile() {
    return unwrap(await commands.openLooseFile());
  },
  async saveDraftAs(path: string) {
    return unwrap(await commands.saveDraftAs(path));
  },
  async discardDraft(path: string) {
    return unwrap(await commands.discardDraft(path));
  },
  async listGlobalRecents() {
    return unwrap(await commands.listGlobalRecents());
  },
  async restoreSession() {
    return unwrap(await commands.restoreSession());
  },
  async restoreDrafts() {
    return unwrap(await commands.restoreDrafts());
  },
  async saveSession(tabs: string[], active: string) {
    return unwrap(await commands.saveSession(tabs, active));
  },
  async releaseWorkspacePaths(paths: string[]) {
    return unwrap(await commands.releaseWorkspacePaths(paths));
  },
  async adoptOpenPaths(paths: string[]) {
    return unwrap(await commands.adoptOpenPaths(paths));
  },
  async getMetadata() {
    return unwrap(await commands.getMetadata());
  },
  async setItemDeco(path: string, icon: string | null, color: string | null) {
    return unwrap(await commands.setItemDeco(path, icon, color));
  },
  async setNoteTags(path: string, tags: string[]) {
    return unwrap(await commands.setNoteTags(path, tags));
  },
  async upsertTagDef(name: string, color: string) {
    return unwrap(await commands.upsertTagDef(name, color));
  },
  async createAndAssignTag(path: string, name: string, color: string) {
    return unwrap(await commands.createAndAssignTag(path, name, color));
  },
  async deleteTagDef(name: string) {
    return unwrap(await commands.deleteTagDef(name));
  },
  async createTitledNote(parent: string, title: string) {
    return unwrap(await commands.createTitledNote(parent, title));
  },
  async searchNotesPalette(
    query: string,
    maxPerNote: number,
    maxTotal: number,
  ) {
    return unwrap(
      await commands.searchNotesPalette(query, maxPerNote, maxTotal),
    );
  },
  async holdClose() {
    await commands.holdClose();
  },
};
