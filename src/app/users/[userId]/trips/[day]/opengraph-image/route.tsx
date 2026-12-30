import { renderRecap } from '../../../recap/2026/opengraph-image/renderRecap';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  props: { params: Promise<{ userId: string; day: string }> }
) {
  const params = await props.params;
  return renderRecap(params.userId, params.day);
}
