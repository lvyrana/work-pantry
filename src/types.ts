export type DataSourceMode = 'live_scan' | 'mock_demo'
export type ConfidenceTier = 'high' | 'medium' | 'low'
export type ReconstructTier = 'verified' | 'theoretical_unverified' | 'not_reconstructible'

export interface ByteRangeEstimate {
  minBytes: number
  maxBytes: number
  confidence: ConfidenceTier
  rationale: string
}

export interface GitTripletStatus {
  isRepo: boolean
  workingTree: 'clean' | 'dirty' | 'unknown' | 'not_applicable'
  dirtyFileCount: number | null
  unpushedCommits: number | null
  remoteVerification: 'unverified'
}

export interface ReviewFolderRecord {
  path: string
  fileCount: number
  logicalBytes: number
  retainedCount: number
  retainedSamples: string[]
  safeToRecycleWhole: boolean
  recommendation: string
  files: string[]
}

export interface ProjectRecord {
  id: string
  name: string
  rootPath: string
  detectedAgents: string[]
  lifecycleStatus: 'active' | 'idle_wrap_candidate' | 'blocked' | 'archived'
  lastActiveAt: string
  deliverablePaths: { path: string; exists: boolean; sizeBytes: number; flaggedFinal?: boolean }[]
  isTask?: boolean
  incomplete?: boolean
  originals?: {path:string; logicalBytes:number}[]
  sources?: {path:string; logicalBytes:number}[]
  workingFiles?: {path:string; logicalBytes:number}[]
  documentCount?: number
  lockfiles: string[]
  runtimePinned: string | null
  reconstructTier: ReconstructTier
  git: GitTripletStatus
  blockReasons: string[]
  assets: {
    reviewBytes?: number
    reviewFiles?: {path: string; kind: string; logicalBytes: number; processFolder?: string | null}[]
    reviewFolders?: ReviewFolderRecord[]
    rawMaterialsBytes: number
    deliverablesBytes: number
    workspaceCodeBytes: number
    reconstructibleCacheLogicalBytes: number
    reconstructibleCacheFreeable: ByteRangeEstimate
    cachePaths: { path: string; kind: string; logicalBytes: number; lastModifiedAt: string }[]
  }
}

export interface CapabilityRecord {
  id: string
  name: string
  kind: 'skill' | 'mcp' | 'cli' | 'agent'
  configPath: string
  declaredVersion: string | null
  usedBy: string[]
  source?: string | null
  hasLocalModifications: boolean | null
  permissions: {
    network: 'none' | 'restricted' | 'unrestricted' | 'unknown_static'
    fileWrite: 'read_only' | 'workspace_only' | 'broad' | 'unknown_static'
    secretsEnvRef: boolean | null
    executableScripts: boolean
    dataScopeNote: string
  }
}

export interface ExclusionRuleStatus {
  ruleId: string
  label: string
  patterns: string[]
  active: boolean
  matchedEntrySkipped: boolean
}

export interface SnapshotPayload {
  schemaVersion: '0.1.0'
  dataSource: DataSourceMode
  scannedAt: string
  scanDurationMs: number
  hostName: string
  profile?: {
    displayName: string
    workspaceLabel: string
  }
  exclusionVerifiedAt: string
  exclusionRules: ExclusionRuleStatus[]
  spaceLedger: {
    logicalTotalBytes: number
    estimatedFreeable: ByteRangeEstimate
    trashedBytes: 0
    verifiedFreedBytes: 0
  }
  projects: ProjectRecord[]
  capabilities: CapabilityRecord[]
}
