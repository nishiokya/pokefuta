import { renderRecap } from './renderRecap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(_request: Request, { params }: { params: { userId: string } }) {
  return renderRecap(params.userId);
}
