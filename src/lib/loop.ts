/**
 * De tool in twee delen. Deel 1: Begrijpen (eenmalig, bij het starten van een klant). Deel 2: de loop, die je elke
 * ronde herhaalt: Bepalen → Maken → Testen → Leren.
 * Zuivere logica (geen netwerk): uit de voortgang van een klant volgt per stap of die klaar is, nu aan de
 * beurt is, of nog moet wachten. Zo toont het klantoverzicht altijd waar je staat en wat de volgende stap is.
 */

export interface LoopInvoer {
	intakePct: number;
	heeftTriggerMap: boolean;
	invalshoeken: number;
	concepten: number;
	/** Concepten waarvan de advertentietekst én het beeld klaar zijn. */
	metKlaar: number;
	live: number;
	getest: number;
	winnaars: number;
}

export type LoopStatus = 'klaar' | 'nu' | 'later';

export interface LoopStap {
	sleutel: 'begrijpen' | 'bepalen' | 'maken' | 'testen' | 'leren';
	/** 1 = eenmalig (Begrijpen), 2 = de loop (elke ronde opnieuw). */
	deel: 1 | 2;
	/** Nummer binnen het deel: de loop telt 1 t/m 4. */
	nummer: number;
	naam: string;
	/** Eén zin: wat doe je in deze stap? */
	taak: string;
	/** Waar zijn we nu in deze stap? (korte cijfers) */
	stand: string;
	status: LoopStatus;
	/** Subpad binnen /klanten/[id]. */
	pad: string;
	/** Tekst op de knop als deze stap aan de beurt is. */
	actie: string;
}

const meervoud = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;

export function bouwLoop(i: LoopInvoer): LoopStap[] {
	const alleKlaar = i.concepten > 0 && i.metKlaar >= i.concepten;
	const klaar = {
		begrijpen: i.heeftTriggerMap,
		bepalen: i.concepten > 0,
		maken: alleKlaar,
		testen: i.concepten > 0 && (i.winnaars > 0 || i.getest >= i.concepten),
		leren: i.winnaars > 0
	};

	const stappen: Omit<LoopStap, 'status'>[] = [
		{
			sleutel: 'begrijpen',
			deel: 1,
			nummer: 1,
			naam: 'Begrijpen',
			taak: 'Intake, positionering en trigger map: waar staan we, en wat willen, vrezen en zeggen klanten?',
			stand: i.heeftTriggerMap
				? meervoud(i.invalshoeken, 'invalshoek', 'invalshoeken')
				: `Intake ${i.intakePct}% ingevuld`,
			pad: i.heeftTriggerMap ? '/triggermap' : i.intakePct < 25 ? '/intake' : '/triggermap',
			actie: i.heeftTriggerMap ? 'Naar de trigger map' : i.intakePct < 25 ? 'Naar de intake' : 'Maak de trigger map'
		},
		{
			sleutel: 'bepalen',
			deel: 2,
			nummer: 1,
			naam: 'Bepalen',
			taak: 'Kies wat je deze ronde test, per bewustzijnsfase.',
			stand: i.concepten > 0 ? meervoud(i.concepten, 'concept', 'concepten') : 'Nog geen testset',
			pad: '/testruimte',
			actie: 'Naar de testruimte'
		},
		{
			sleutel: 'maken',
			deel: 2,
			nummer: 2,
			naam: 'Maken',
			taak: 'Advertentietekst en beeld per concept.',
			stand: i.concepten > 0 ? `${i.metKlaar} van ${i.concepten} klaar` : 'Wacht op concepten',
			pad: '/productie',
			actie: 'Naar de creatie'
		},
		{
			sleutel: 'testen',
			deel: 2,
			nummer: 3,
			naam: 'Testen',
			taak: 'Zet live en volg wie voorloopt en wie achterloopt.',
			stand: i.live > 0 ? `${i.live} live · ${i.getest} getest` : i.getest > 0 ? `${i.getest} getest` : 'Nog niets live',
			pad: '/testbord',
			actie: 'Naar het testbord'
		},
		{
			sleutel: 'leren',
			deel: 2,
			nummer: 4,
			naam: 'Leren',
			taak: 'Kies de winnaars en bouw voort in de volgende ronde.',
			stand: meervoud(i.winnaars, 'winnaar', 'winnaars'),
			pad: '/learnings',
			actie: 'Naar de learnings'
		}
	];

	// De eerste stap die nog niet klaar is, is aan de beurt. Alles ervoor is klaar, alles erna wacht.
	let nuGezet = false;
	return stappen.map((s) => {
		let status: LoopStatus;
		if (klaar[s.sleutel] && !nuGezet) status = 'klaar';
		else if (!nuGezet) {
			status = 'nu';
			nuGezet = true;
		} else status = 'later';
		return { ...s, status };
	});
}

/** Alles klaar? Dan is de volgende ronde de logische stap (de loop sluit zich). */
export function loopRondIsAf(stappen: LoopStap[]): boolean {
	return stappen.every((s) => s.status === 'klaar');
}
