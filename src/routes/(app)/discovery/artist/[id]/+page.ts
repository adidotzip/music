import type { PageLoad } from './$types.d.ts'

export const load: PageLoad = ({ params }): { id: string } => ({ id: params.id })
