import { renderRecap } from './renderRecap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, props: { params: Promise<{ userId: string }> }) {
  const params = await props.params;
  return renderRecap(params.userId);
}
