// The sites and apps that may read files from a Storage bucket (its CORS list). `firebase deploy` does not cover it,
// so the deploy scripts compare configs/deploys/<target>/storage-cors.json with the live bucket and update it.

const sorted = values => [...(values ?? [])].map(String).sort()

function normalized(cors) {
  return JSON.stringify((cors ?? []).map(entry => ({
    origin: sorted(entry.origin),
    method: sorted(entry.method),
    responseHeader: sorted(entry.responseHeader),
    maxAgeSeconds: Number(entry.maxAgeSeconds ?? 0),
  })))
}

const origins = cors => new Set((cors ?? []).flatMap(entry => entry.origin ?? []))
const outputOf = result => `${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}`.trim()

export function storageBucketName(projectId) {
  if (!/^[a-z0-9-]+$/.test(projectId)) throw new Error(`Invalid Firebase project id: ${projectId}`)
  return `${projectId}.firebasestorage.app`
}

function readLiveCors(bucket, execute) {
  const result = execute('gcloud', ['storage', 'buckets', 'describe', `gs://${bucket}`, '--format=json(cors_config)'])
  if (result.status !== 0) throw new Error(`Could not read the allowed origins of ${bucket}. Check that gcloud is signed in.\n${outputOf(result)}`.trim())
  return JSON.parse(result.stdout.trim() || '{}')?.cors_config ?? []
}

/** Compares the wanted list with the live bucket. Changes nothing. */
export function planStorageCors({ projectId, wanted, execute }) {
  if (!Array.isArray(wanted) || origins(wanted).size === 0) throw new Error('storage-cors.json must list at least one origin.')
  const bucket = storageBucketName(projectId)
  const live = readLiveCors(bucket, execute)
  const wantedOrigins = origins(wanted)
  const liveOrigins = origins(live)
  return {
    bucket,
    changed: normalized(live) !== normalized(wanted),
    added: [...wantedOrigins].filter(origin => !liveOrigins.has(origin)),
    removed: [...liveOrigins].filter(origin => !wantedOrigins.has(origin)),
  }
}

/** Makes the live bucket match the file, then reads it back to be sure. */
export function applyStorageCors({ projectId, wanted, corsFile, execute }) {
  const plan = planStorageCors({ projectId, wanted, execute })
  if (!plan.changed) return plan
  const updated = execute('gcloud', ['storage', 'buckets', 'update', `gs://${plan.bucket}`, `--cors-file=${corsFile}`])
  if (updated.status !== 0) throw new Error(`Could not update the allowed origins of ${plan.bucket}.\n${outputOf(updated)}`.trim())
  if (normalized(readLiveCors(plan.bucket, execute)) !== normalized(wanted))
    throw new Error(`The allowed origins of ${plan.bucket} were updated, but the bucket still shows a different list.`)
  return plan
}
