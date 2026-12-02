/** Klantlogo's: validatie en initialen. Zuivere logica, zowel in de browser als op de server te gebruiken. */

/** Maximale lengte van de data-URL (het logo wordt in de browser al verkleind, dit is de vangrail). */
export const LOGO_MAX_TEKENS = 80_000;

const LOGO_PATROON = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

/** Geeft het logo terug als het een veilige, kleine afbeelding is; anders null. */
export function geldigLogo(v: unknown): string | null {
	const s = String(v ?? '').trim();
	if (!s || s.length > LOGO_MAX_TEKENS) return null;
	return LOGO_PATROON.test(s) ? s : null;
}

/** Twee letters uit de naam, voor als er geen logo is. */
export function initialen(naam: string | null | undefined): string {
	const delen = String(naam ?? '')
		.replace(/[^a-zA-Z0-9\s]/g, ' ')
		.split(/\s+/)
		.filter(Boolean);
	if (delen.length === 0) return '?';
	if (delen.length === 1) return delen[0].slice(0, 2).toUpperCase();
	return (delen[0][0] + delen[1][0]).toUpperCase();
}
