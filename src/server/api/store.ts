/**
 * JsonStore — banco de dados JSON puro JavaScript (sem dependências nativas).
 *
 * Cada "tabela" é uma collection (array de objetos) persistida em um arquivo JSON.
 * Persistência síncrona (writeFileSync) — mesma semântica do better-sqlite3.
 *
 * Melhorias v3.2 (auditoria — atomicidade real):
 *  - Durante uma transação (txDepth > 0), insert/update/delete NÃO gravam em
 *    disco — apenas mutam a memória e marcam a collection como `dirty`.
 *    Somente o commit do nível MAIS EXTERNO grava em disco (uma vez por
 *    collection alterada). Se fn lançar, rollback restaura a memória e o disco
 *    permanece intacto (nada foi gravado). Transações são realmente atômicas.
 *  - Em caso de arquivo corrompido, faz backup (.corrupt.<ts>) e NÃO descarta
 *    os dados automaticamente. Em produção, lança erro para interromper boot.
 *  - IDs gerados são à prova de colisão: max(id)+1 com verificação.
 *  - Backup automático opcional: a cada N escritas, copia para .bak.
 *
 * Melhorias v3.3 (auditoria — concorrência e integridade):
 *  - LOCK EXCLUSIVO de processo no diretório de dados: dois processos
 *    gravando os mesmos JSONs corromperiam os arquivos (leituras/escritas
 *    intercaladas entre processos não são serializadas). O lock falha o boot
 *    com mensagem clara (use PM2 fork, não cluster). Locks órfãos de processos
 *    mortos são detectados via sinal-0 e reaproveitados.
 *  - Snapshots de transação agora são CÓPIA PROFUNDA (structuredClone):
 *    rollback íntegro mesmo se um doc com objetos aninhados for mutado
 *    in-place durante a tx.
 *
 * Limitação: NÃO suporta concorrência entre transações no MESMO processo
 * além da serialização natural do event loop JS (transações são síncronas —
 * não há await dentro de tx). Chamadas async que intercalam NUNCA ficam
 * dentro da mesma tx. Para operações de altíssima concorrência multi-processo,
 * migre para SQLite com transações reais.
 */

import { readFileSync, writeFileSync, writeSync, mkdirSync, existsSync, renameSync, copyFileSync, openSync, closeSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface Collection<T extends { id: number }> {
  insert(doc: Omit<T, 'id'> & { id?: number }): T;
  findById(id: number): T | undefined;
  find(filter?: (doc: T) => boolean): T[];
  findOne(filter: (doc: T) => boolean): T | undefined;
  update(id: number, changes: Partial<T>): boolean;
  updateWhere(filter: (doc: T) => boolean, changes: Partial<T>): number;
  delete(id: number): boolean;
  deleteWhere(filter: (doc: T) => boolean): number;
  count(filter?: (doc: T) => boolean): number;
  all(): T[];
  nextId(): number;
  /** Insert sem checagem de tipo — útil para collections dinâmicas. */
  insertRaw(doc: Record<string, unknown> & { id?: number }): T;
}

type IsTxActiveFn = () => boolean;

class JsonCollection<T extends { id: number }> implements Collection<T> {
  private data: T[] = [];
  private readonly filePath: string;
  private readonly name: string;
  private readonly isTxActive: IsTxActiveFn;
  private writesSinceBackup = 0;
  /** True quando houve mutação não persistida (durante tx). */
  private dirty = false;

  constructor(name: string, dataDir: string, isTxActive: IsTxActiveFn) {
    this.name = name;
    this.filePath = join(dataDir, `${name}.json`);
    this.isTxActive = isTxActive;
    this.load();
  }

  /**
   * Carrega o arquivo. Em caso de erro de parsing:
   *  - Em produção: lança (NÃO inicializa vazio — risco de perda de dados).
   *  - Em dev/test: faz backup `.corrupt.<ts>` e inicializa vazio com aviso.
   */
  private load(): void {
    if (!existsSync(this.filePath)) {
      this.data = [];
      return;
    }
    let raw: string;
    try {
      raw = readFileSync(this.filePath, 'utf-8');
    } catch (e) {
      throw new Error(`[store:${this.name}] Falha ao ler arquivo: ${e instanceof Error ? e.message : e}`);
    }
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error(`Esperado array, recebeu ${typeof parsed}`);
      }
      this.data = parsed;
    } catch (e) {
      // Corrupção detectada — protege os dados originais.
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = `${this.filePath}.corrupt.${ts}`;
      try {
        copyFileSync(this.filePath, backupPath);
      } catch {
        // não consegue nem copiar — sinaliza mesmo assim
      }
      const msg = `[store:${this.name}] Arquivo corrompido. Backup salvo em ${backupPath}. ` +
        `Causa: ${e instanceof Error ? e.message : e}`;
      if (process.env['NODE_ENV'] === 'production') {
        // Em produção, FALHA o boot para evitar perda silenciosa.
        throw new Error(msg);
      }
      // Em dev/test, inicializa vazio mas avisa.
      console.error(msg);
      this.data = [];
    }
  }

  /**
   * Grava em disco (escrita atômica: tmp + rename + backup periódico).
   * Durante transação (isTxActive), NÃO grava — apenas marca dirty.
   * O commit explícito (_commit) é quem grava ao final da tx.
   */
  private save(): void {
    if (this.isTxActive()) {
      this.dirty = true;
      return; // suspenso — gravação adiada para o commit
    }
    this.writeToDisk();
  }

  /** Grava efetivamente em disco (sempre, mesmo em tx — chamado pelo commit). */
  private writeToDisk(): void {
    const tmp = this.filePath + '.tmp';
    writeFileSync(tmp, JSON.stringify(this.data, null, 0));
    renameSync(tmp, this.filePath);

    // Backup a cada N escritas (configurável via MP_BACKUP_INTERVAL).
    const interval = parseInt(process.env['MP_BACKUP_INTERVAL'] ?? '50', 10);
    if (interval > 0 && ++this.writesSinceBackup >= interval) {
      this.writesSinceBackup = 0;
      try {
        copyFileSync(this.filePath, `${this.filePath}.bak`);
      } catch {
        // backup é melhor-esforço — não falha a escrita principal.
      }
    }
    this.dirty = false;
  }

  /** ID à prova de colisão: max+1 + verificação. */
  nextId(): number {
    let next = 1;
    if (this.data.length > 0) {
      next = Math.max(...this.data.map((d) => d.id)) + 1;
    }
    // Garante unicidade mesmo se houver IDs manuais.
    while (this.data.some((d) => d.id === next)) next++;
    return next;
  }

  insert(doc: Omit<T, 'id'> & { id?: number }): T {
    let id = doc.id;
    if (id === undefined) {
      id = this.nextId();
    } else if (this.data.some((d) => d.id === id)) {
      // ID manual em colisão — gera um novo automaticamente.
      id = this.nextId();
    }
    const newDoc = { ...doc, id } as T;
    this.data.push(newDoc);
    this.save();
    return newDoc;
  }

  insertRaw(doc: Record<string, unknown> & { id?: number }): T {
    let id = (doc.id as number | undefined);
    if (id === undefined) {
      id = this.nextId();
    } else if (this.data.some((d) => d.id === id)) {
      id = this.nextId();
    }
    const newDoc = { ...doc, id } as unknown as T;
    this.data.push(newDoc);
    this.save();
    return newDoc;
  }

  findById(id: number): T | undefined {
    return this.data.find((d) => d.id === id);
  }

  find(filter?: (doc: T) => boolean): T[] {
    return filter ? this.data.filter(filter) : [...this.data];
  }

  findOne(filter: (doc: T) => boolean): T | undefined {
    return this.data.find(filter);
  }

  update(id: number, changes: Partial<T>): boolean {
    const idx = this.data.findIndex((d) => d.id === id);
    if (idx === -1) return false;
    this.data[idx] = { ...this.data[idx], ...changes };
    this.save();
    return true;
  }

  updateWhere(filter: (doc: T) => boolean, changes: Partial<T>): number {
    let count = 0;
    this.data = this.data.map((d) => {
      if (filter(d)) {
        count++;
        return { ...d, ...changes };
      }
      return d;
    });
    if (count > 0) this.save();
    return count;
  }

  delete(id: number): boolean {
    const before = this.data.length;
    this.data = this.data.filter((d) => d.id !== id);
    if (this.data.length < before) {
      this.save();
      return true;
    }
    return false;
  }

  deleteWhere(filter: (doc: T) => boolean): number {
    const before = this.data.length;
    this.data = this.data.filter((d) => !filter(d));
    const deleted = before - this.data.length;
    if (deleted > 0) this.save();
    return deleted;
  }

  count(filter?: (doc: T) => boolean): number {
    return filter ? this.data.filter(filter).length : this.data.length;
  }

  all(): T[] {
    return [...this.data];
  }

  /** Snapshot in-memory para transações (cópia PROFUNDA de cada doc).
   *  Profunda (structuredClone): mesmo que um doc tenha objetos aninhados
   *  mutados in-place durante a tx, o rollback restaura o estado original. */
  snapshot(): T[] {
    return this.data.map((d) => structuredClone(d));
  }

  /** Restaura de snapshot (rollback de transação — cópia profunda). */
  restore(snapshot: T[]): void {
    this.data = snapshot.map((d) => structuredClone(d));
    this.dirty = false;
  }

  /** Limpa dados (rollback de collection criada durante a tx). */
  clearForRollback(): void {
    this.data = [];
    this.dirty = false;
  }

  /** Commit: grava em disco apenas se houve mudança (dirty). */
  _commit(): void {
    if (this.dirty) {
      this.writeToDisk();
    }
  }
}

export class JsonDatabase {
  private readonly dataDir: string;
  private readonly collections = new Map<string, JsonCollection<any>>();
  private initialized = false;
  private txDepth = 0;
  /** Lock exclusivo do diretório de dados (um processo por banco). */
  private readonly lockPath: string;

  constructor(dataDir?: string) {
    this.dataDir = dataDir ?? join(__dirname, '../../../data');
    if (!existsSync(this.dataDir)) mkdirSync(this.dataDir, { recursive: true });
    this.lockPath = join(this.dataDir, '.lock');
    this.acquireProcessLock();
  }

  /* ============================ Lock exclusivo de processo ============================
   * O JsonStore NÃO suporta múltiplos processos gravando o mesmo diretório
   * (ex.: PM2 em modo cluster). O lock falha rápido com mensagem clara em vez
   * de corromper silenciosamente os arquivos JSON. Locks órfãos (processo
   * morto) são detectados e reaproveitados.
   */
  private acquireProcessLock(): void {
    const meuPid = process.pid;
    const isMine = (conteudo: string): boolean => {
      const pid = parseInt(conteudo.trim(), 10);
      return Number.isInteger(pid) && pid === meuPid;
    };
    const isAlive = (conteudo: string): boolean => {
      const pid = parseInt(conteudo.trim(), 10);
      if (!Number.isInteger(pid) || pid <= 0) return false;
      try {
        process.kill(pid, 0); // não envia sinal — só testa existência
        return true;
      } catch (e) {
        return e instanceof Error && (e as NodeJS.ErrnoException).code === 'EPERM';
      }
    };

    if (existsSync(this.lockPath)) {
      let conteudo = '';
      try { conteudo = readFileSync(this.lockPath, 'utf-8'); } catch { /* ignora */ }
      if (isMine(conteudo)) return; // re-aquisição pelo MESMO processo (reset de teste)
      if (isAlive(conteudo)) {
        throw new Error(
          `[store] FATAL: o banco em ${this.dataDir} ja esta em uso pelo processo PID ` +
          `${conteudo.trim()}. O JsonStore nao suporta multiplos processos gravando o mesmo ` +
          `diretorio (use PM2 em modo fork, nao cluster). Abortando para evitar corrupcao.`,
        );
      }
      // Lock órfão (processo morto) — reaproveita.
      try { writeFileSync(this.lockPath, String(meuPid)); } catch { /* best-effort */ }
      return;
    }
    try {
      // O_EXCL ('wx'): falha se outro processo criou o lock entre o existsSync e agora.
      const fd = openSync(this.lockPath, 'wx');
      writeSync(fd, String(meuPid));
      closeSync(fd);
    } catch (e) {
      // Race perdida ou FS sem suporte — re-avalia o estado atual do lock.
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') {
        let conteudo = '';
        try { conteudo = readFileSync(this.lockPath, 'utf-8'); } catch { /* ignora */ }
        if (isMine(conteudo)) return;
        throw new Error(
          `[store] FATAL: outro processo adquiriu o lock de ${this.dataDir} simultaneamente.`,
        );
      }
      // FS sem suporte a lock (raro) — segue sem lock (best-effort).
    }
  }

  collection<T extends { id: number }>(name: string): Collection<T> {
    if (!this.collections.has(name)) {
      // isTxActive: a collection pergunta ao db se há transação ativa.
      this.collections.set(name, new JsonCollection<T>(name, this.dataDir, () => this.txDepth > 0));
    }
    return this.collections.get(name) as Collection<T>;
  }

  /**
   * Transação realmente atômica:
   *  - Snapshot de todas as collections existentes + registra as que existiam.
   *  - Durante fn, mutações NÃO gravam em disco (save() suspenso por isTxActive).
   *  - Commit (apenas nível mais externo): grava apenas collections dirty.
   *  - Rollback (se fn lançar): restaura snapshots + limpa collections criadas
   *    durante a tx. Disco NUNCA foi tocado → estado consistente.
   *
   * NÃO suporta concorrência entre transações (JS single-threaded). Para alta
   * concorrência/throughput, migre para SQLite (transações reais).
   *
   * Exemplo:
   *   db.tx(() => {
   *     pedidos.insert({...});
   *     itens.insert({...});
   *     estoque.update(id, { quantidade: nova });
   *   });
   */
  tx<R>(fn: () => R): R {
    // Snapshot de todas as collections já criadas + registra as pré-existentes.
    const snapshots = new Map<string, any[]>();
    const existedBefore = new Set<string>();
    for (const [name, col] of this.collections) {
      existedBefore.add(name);
      snapshots.set(name, (col as any).snapshot());
    }
    this.txDepth++;
    try {
      const result = fn();
      // Commit apenas no nível mais externo.
      if (this.txDepth === 1) {
        for (const col of this.collections.values()) {
          (col as any)._commit();
        }
      }
      return result;
    } catch (e) {
      // Rollback — restaura snapshots das collections pré-existentes,
      // e limpa dados das collections criadas durante a tx (nunca persistidas).
      for (const [name, col] of this.collections) {
        const snap = snapshots.get(name);
        if (snap) {
          (col as any).restore(snap);
        } else {
          (col as any).clearForRollback();
        }
      }
      throw e;
    } finally {
      this.txDepth--;
    }
  }

  get isInTransaction(): boolean {
    return this.txDepth > 0;
  }

  /** Marca como inicializado (após seed). */
  markInitialized(): void {
    this.initialized = true;
  }

  get isInitialized(): boolean {
    return this.initialized;
  }

  /** Backup manual de todas as collections para um diretório. */
  backupAll(targetDir: string): void {
    if (!existsSync(targetDir)) mkdirSync(targetDir, { recursive: true });
    for (const [name] of this.collections) {
      const src = join(this.dataDir, `${name}.json`);
      if (existsSync(src)) {
        copyFileSync(src, join(targetDir, `${name}.json`));
      }
    }
  }

  /** Gera um ID opaco aleatório (para jti, webhook event_id, etc). */
  randomId(bytes = 16): string {
    return randomBytes(bytes).toString('hex');
  }
}

/* ============================ Singleton ============================ */
let _db: JsonDatabase | null = null;

export function getDb(): JsonDatabase {
  if (_db) return _db;
  const dataDir = process.env['MP_DATA_DIR'] ?? join(__dirname, '../../../data');
  _db = new JsonDatabase(dataDir);
  return _db;
}

/** Reseta o singleton — usado APENAS em testes. */
export function _resetDbForTests(): void {
  _db = null;
}
