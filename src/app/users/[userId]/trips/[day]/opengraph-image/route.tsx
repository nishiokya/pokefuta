import { renderRecap } from '../../../recap/2026/opengraph-image/renderRecap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(_request: Request, { params }: { params: { userId: string; day: string } }) {
  return renderRecap(params.userId, params.day);
}
