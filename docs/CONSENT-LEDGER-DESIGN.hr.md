# Arhitektura opcionalne serverske evidencije privola — nacrt

**Status:** opcionalna SQLite serverska primitiva u `tools/consent_ledger.py`; nije aktivirana ni integrirana u javni runtime. SQL nacrt ispod ostaje prijedlog za buduću višekorisničku produkcijsku implementaciju.
**Temeljna odluka:** server-side ledger nije potreban za svaku integraciju; prije uvođenja mora biti definiran dokazni zahtjev, voditelj obrade, pravna osnova i rok čuvanja.

## Tok podataka

1. Korisnik odlučuje nakon jasnog opt-ina na svojoj web-stranici.
2. Ako ga operator **izričito konfigurira**, backend generira slučajan pseudonimni token sa životnim vijekom i zapisuje odluku uz verziju obavijesti.
3. Poslužitelj verificira origin, CSRF token, autentifikaciju sesije gdje primjenjivo i validira shemu, vrste, revision i veličinu payload-a. Browser nije autoritet za legitimnost privole niti smije proizvoljno potpisivati receipt.
4. Događaj se zapisuje u minimalni append-only audit log. Ispravci i opozivi se zapisuju kao novi događaji, bez prepisivanja starih dokaza.
5. Backend omogućuje kontrolu pristupa, izvoz i brisanje/pseudonimizaciju prema utvrđenim pravima i obvezama; automatizirano uklanjanje nakon retencije.

## Predložena SQL shema (nije instalacijski skript)

```sql
CREATE TABLE consent_ledger_events (
  event_id BINARY(16) PRIMARY KEY,
  subject_token_hash BINARY(32) NOT NULL,
  policy_revision VARCHAR(60) NOT NULL,
  purpose_schema_version SMALLINT UNSIGNED NOT NULL,
  categories_json JSON NOT NULL,
  services_json JSON NOT NULL,
  event_type ENUM('decision','withdrawal','policy_change') NOT NULL,
  recorded_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  signing_key_id VARCHAR(32) NOT NULL,
  integrity_tag BINARY(32) NOT NULL,
  INDEX idx_token (subject_token_hash, recorded_at),
  INDEX idx_expiry (expires_at)
);
```

`subject_token_hash` mora biti računat kao HMAC tajnog, rotirajućeg poslužiteljskog ključa nad slučajnim tokenom, **ne** hash IP adrese ili email adrese. `integrity_tag` je HMAC nad kanonskim zapisom događaja za detekciju manipulacije; ključevi su izvan repozitorija i baze, s rotacijom i kontrolom pristupa.

## Privatnost i sigurnost

- Bez zadane pohrane IP adresa, user-agenta, geo-lokacije ili fingerprinta.
- Stroga kontrola pristupa, audit svakog administratorskog čitanja, enkripcija transporta i baze, backup i rollback.
- Ograničen CORS; nikad univerzalni unauthenticated endpoint s trajnom pohranom.
- Retencija se određuje prema pravnoj svrsi, a ne proizvoljno; provesti erase job i backup retention.
- Važno: evidencija odluke ne dokazuje da nijedan tracker nije bio aktiviran prije privole — zaseban network audit ostaje potreban.

## Dodatne obveze prije razvoja
Potvrditi voditelja obrade, nositelja ledger infrastrukture, svrhu, prava, obavijest, DPIA kada je potrebna, podatkovne ugovore i testove integriteta. Ovaj dokument ne predstavlja produkcijski ledger.

## Implementirana lokalna SQLite primitiva

Operator sam kreira privatnu bazu izvan web root-a, generira ključ od najmanje 32 slučajna bajta i slučajne 32-bajtne tokene subjekta. `ConsentLedger` zahtijeva eksplicitni scope, revision, key ID, rok čuvanja i katalog servisnih kategorija. Metode `record`, `history`, `purge_expired` i `erase_subject` ne otvaraju HTTP endpoint. Svaki događaj je transakcijski spremljen i autentificiran HMAC-SHA256; replay istog request ID-a za isti subjekt je idempotentan, konflikt se odbija. Subjekt se sprema kao domenski odvojeni HMAC, ne kao izvorni token. Podržani su decision, withdrawal i gpc_optout. Test: `python3 tests/consent_ledger_test.py`.

Ograničenja: operator mora osigurati autentifikaciju, CSRF/origin, autorizaciju, privatne dozvole datoteka, enkripciju diska/backupa, raspored retencije i životni ciklus ključa. Primitiva ne dokazuje da je browserov iskaz istinit. HMAC pojedinačnih događaja ne otkriva brisanje cijelog zapisa ili rollback baze; neovisni monotoni registar i rotacija ključeva nisu implementirani. Nema automatskog slanja podataka, browser identifikatora, IP/UA evidencije niti produkcijske integracije. Ne distribuirati privatni ključ.

## Neovisna kontrolna točka

`checkpoint(anchor_key=...)` izračunava autentificirani digest svih redaka u konzistentnoj SQLite read transakciji, uključujući njihov redoslijed. Ključ sidra mora biti različit od ključa evidencije. Najnoviju kontrolnu točku operator mora sačuvati izvan baze u neovisnom pouzdanom spremištu. `verify_checkpoint(expected, anchor_key=...)` provjerava stanje prema toj konkretnoj točki. Legitiman upis, brisanje ili retencija mijenjaju digest; potrebno je izvesti novu točku nakon autoriziranih izmjena. Ovaj mehanizam detektira rollback u odnosu na neovisno sačuvanu točku, ali ne osigurava sam monotoni vanjski registar, atomsko sidrenje između sustava niti automatsku blokadu svih upisa. Nemojte kao pouzdanu točku koristiti zapis vraćen iz iste sigurnosne kopije.

## Privatni serverski API

`tools/consent_ledger_api.py` izlaže WSGI factory `make_app(ledger, api_key=...)` za jedan operatorski scope. Samo autentificirani POST `/v1/events`, ograničenje JSON tijela na 8192 bajta, stroga shema i revizija, odbijanje duplikata JSON ključeva, bez CORS-a ili javnog read endpointa. Ključ je 32 slučajna bajta u hex formatu i ne smije se pojaviti u browseru. Povrat je samo ID događaja ili općenita greška. To nije samostalna javna web usluga; operator mora postaviti privatni HTTPS ingress, zaštitu od zloupotrebe, autentifikaciju i autorizaciju posjetitelja u aplikaciji koja poziva servis, CSRF, sigurnu dodjelu tokena i server-side provjeru GPC. Ne logirati Authorization, tijelo niti subject token. WordPress automatsko prikupljanje nije povezano. Test: `python3 tests/consent_ledger_api_test.py`.

WordPress GitHub distribucija uključuje opcionalni `record_ledger_event(array $event)` server-side konektor. Operater mora definirati `BCC_LEDGER_ENDPOINT` (HTTPS `/v1/events`) i `BCC_LEDGER_API_KEY` izvan javnog koda. Konektor ne registrira javnu rutu, ne generira korisnički identifikator, ne šalje automatski odluke, ne prati posjetitelje i ne utječe na lokalni banner ako ledger nije konfiguriran. Pozivatelj je odgovoran za autentifikaciju, autorizaciju, CSRF, GPC, valjanu svrhu i token. WordPress.org kandidat izostavlja ovaj konektor. Potrebna je zasebna live end-to-end verifikacija s privatnim API-jem.

### Rotacija pristupnog ključa API-ja

Factory `make_app` prihvaća opcionalni `previous_api_key` tijekom kontrolirane migracije pozivatelja. Oba ključa moraju biti različita i slučajna; nakon migracije uklonite prethodni ključ i ponovno pokrenite servis. Nema automatskog isteka preklapanja, pa ga operator mora vremenski ograničiti. Ovo rotira API autentifikaciju, ne HMAC ključ povijesnih zapisa, pseudonimizacijski ključ ili ključ neovisnog sidra. Ti ključevi zahtijevaju zaseban verificiran migracijski postupak. Erasure sada provjerava integritet ciljanih redaka prije brisanja; istekli ponovljeni zahtjev se odbija dok je njegov zapis prisutan. Nakon retencijskog brisanja trajna replay zaštita zahtijevala bi dodatnu strategiju.

Opcionalna WordPress REST ruta omogućuje autentificirani prijem odluke prijavljenog korisnika uz eksplicitni opt-in operatora i pouzdani resolver slučajnog tokena subjekta. Ne uključuje anonimne posjetitelje niti automatsku browser dostavu. Vidi [WordPress](WORDPRESS.hr.md).

## Autentificirani lokalni lanac (v0.11.10 kandidat)

SQLite transakcije provjeravaju HMAC lanac svih preostalih događaja, broj zapisa i autentificirani vrh u `integrity_state` prije čitanja i promjena. Upisi, retencija i brisanje subjekta osvježavaju stanje u istoj transakciji. Migracija starog formata provjerava svaki preostali zapis i ne može dokazati da ranije nije bilo brisanja. Novi binding sprječava tiho ponovno inicijaliziranje nedostajućeg stanja u novom formatu. Obnova cijelog starog snapshot-a i dalje zahtijeva neovisni pouzdani checkpoint. Ovo je lokalni lanac, ne monotoni vanjski witness. Provjera je streaming O(n), a ne skalabilni Merkle indeks; povijest pojedinog subjekta još vraća listu. Stara binarna verzija ne smije se koristiti s migriranom bazom; prije nadogradnje napraviti verificirani backup. Brisanje ponovno računa lanac bez zadržavanja obrisanih identifikatora u lancu.

## Opcionalno monotono sidro — v0.11.10 kandidat

`PersistentAnchor(path, key=..., scope=..., key_id=...)` koristi zasebnu SQLite evidenciju, različit ključ, autentificiran monoton brojač i compare-and-swap. Najprije verificirati postojeći ledger i backup; eksplicitno otvoriti `ConsentLedger(..., anchor=anchor, enroll_anchor=True)` samo jednom na novoj ili već migriranoj v2 bazi. Naknadno koristiti `anchor=anchor` bez enrollment opcije. Ne koristiti isti direktorij za backup obaju spremišta; witness mora imati zasebnu administrativnu kontrolu i izvanjski zaštićen backup. Ne vraćati ga zajedno s ledgerom. Nema automatskog stvaranja nestalog sidra. Marker je vezan uz HMAC stanje lanca i slučajnu jednokratnu vrijednost, tako da ponovljeno stanje nakon erasure nije isti checkpoint. Upis sidra prethodi commit-u ledgera; ako se proces prekine između njih, sljedeće operacije odbijaju staro stanje. Ovo je fail-closed detekcija, ne automatski crash-safe oporavak: administrator mora pribaviti stanje koje odgovara sidru ili provesti neovisno autorizirani postupak oporavka. Ako napadač može vratiti oba spremišta ili ukloniti konfiguraciju i vratiti staru neanchored bazu, lokalna implementacija ne može dokazati svježinu. U produkciji su potrebni neovisna kontrola konfiguracije i udaljeni witness s vlastitim identitetom, autentifikacijom i zaštitom od rollbacka. Ledger i witness nisu obvezni za osnovnu CMP funkcionalnost.

## Trajni transakcijski intent i oporavak

Za već upisanu v3 bazu novi postupak najprije u istoj SQLite transakciji trajno sprema podatke, autentificirano stanje lanca i HMAC intent (prethodni i novi marker), a zatim izvršava idempotentni CAS na witnessu. Pri ponovnom otvaranju, čitanju ili upisu, uz SQLite write lock, provjerava se cijeli lanac, novi marker i intent. Witness smije biti samo na prethodnom ili novom markeru; u prvom slučaju dovršava se napredovanje, u drugom nema dodatnog povećavanja generacije. Svako drugo stanje odbija se. Intent sadrži samo markere, ne sadržaj događaja, i ostaje kao dokaz posljednjeg prijelaza do sljedeće izmjene. Prekid tijekom upisa/brisanja ne može vratiti već potvrđenu generaciju; zahtjev koji je dobio grešku može biti lokalno trajno spremljen i dovršen kasnije, stoga ponoviti isti request ID. Ako drugi proces već napreduje, prvi poziv može dobiti grešku nakon trajnog upisa. Početni enrollment još koristi witness-first postupak i nije automatski oporavljiv. Nedostupnost, gubitak ili rollback witness spremišta, ili vraćanje oba spremišta, zahtijeva neovisnu operatorsku zaštitu. Ovaj postupak zamjenjuje raniji witness-first protokol za redovne mutacije, ne za inicijalni enrollment.

## Neovisni HTTPS witness

Na zasebnom operatorovom hostu, u privatnom WSGI servisu, konstruirati `PersistentAnchor` s vlastitim ključem i `make_witness_app(anchor, api_key=credential, allow_enrollment=True)` samo tijekom inicijalnog upisa. API credential mora biti zasebnih 32 slučajna bajta, a ključ witness spremišta nikad se ne prenosi klijentu. Na ledger hostu koristiti `RemoteAnchor("https://witness.example.org/v1/witness", key=credential, scope=..., key_id=...)`; opcionalni `cafile` određuje pouzdani CA. Nakon uspješnog enrollmenta isključiti allow_enrollment. WSGI server mora pouzdano postavljati wsgi.url_scheme=https, filtrirati forwarded zaglavlja, ograničiti zahtjeve i vrijeme obrade, ne logirati Authorization ili tijela te imati privatnu pohranu izvan zajedničkog backupa. Koristiti standardni TLS s verifikacijom certifikata i hostnamea; klijent ne slijedi redirecte ni proxy environment. API provjerava scope, ključni ID, challenge, shemu i CAS. Testovi koriste in-process WSGI transport i simulaciju HTTPS odgovora; stvarni TLS deployment, neovisna administrativna kontrola, provisioning recovery i key rotation još nisu verificirani. Ovaj servis nije obvezan za browser CMP.

## Oporavak enrollmenta i rotacija pristupnog ključa

Početni enrollment sada prvo trajno sprema HMAC intent u ledger, zatim objavljuje witness bazu bez prepisivanja postojeće datoteke. Witness se inicijalizira u privremenoj SQLite datoteci i objavljuje atomskim hard-linkom u privatnom direktoriju na istom filesystemu; POSIX direktorij se fsync-a. Potreban je filesystem koji podržava hard-link i SQLite trajnost. Nakon prekida operator smije ponoviti `enroll_anchor=True` samo s istom bazom, identitetom, ključevima i witnessom dok postoji autentificirani pending intent. Ponovni pokušaj potvrđuje točno isti marker i generaciju 0, ne prepisuje konfliktno sidro. Redovno otvaranje odbija pending enrollment; nakon dovršetka ponovni enrollment je zabranjen. Ne koristiti enrollment za obnovu izgubljenog već potvrđenog witnessa. Rotacija HTTP bearer credentiala podržava eksplicitni prethodni ključ s obveznim UTC Unix rokom (najviše 24 sata od pokretanja servisa); istek se provjerava pri svakom zahtjevu. To nije rotacija HMAC ključa ledgera ili witness spremišta. CI uključuje stvarni lokalni TLS socket s provjerom valjanog CA, nepoznatog CA i pogrešnog hostnamea. Test nije dokaz produkcijskog udaljenog deploymenta.

## Trajni autentificirani Merkle indeks — v0.11.10 kandidat

`merkle_nodes` pohranjuje HMAC-SHA256 listove i dovršena binarna podstabla u determinističkom redoslijedu te korijen koji veže broj listova, scope, key ID i uređene vrhove podstabala. `merkle_checkpoint()` vraća verificirani korijen. Puna provjera uspoređuje svaki pohranjeni čvor s ponovno izračunatim čvorom, uključujući nedostajuće i dodatne čvorove. Upis, brisanje i retencija obnavljaju indeks u istoj SQLite transakciji. Migracija stare baze bez tablice gradi izvedeni indeks nakon provjere postojećeg HMAC lanca; provjera witnessa ostaje obvezna i ne mijenja postojeći format markera. Ako je cijela izvedena tablica uklonjena, ponovno otvaranje može je rekonstruirati iz autenticiranih podataka; postojeća oštećena ili prazna tablica odbija se. Indeks nema zasebnu dokaznu svježinu izvan postojećeg witnessa. Radna memorija frontiera je O(log n), ali puna verifikacija i ponovno izgrađivanje ostaju O(n); još nisu implementirani inkrementalni update, inclusion proof API ili skalabilni Merkle GC. Erasure uklanja čvorove obrisanih zapisa, bez trajnog zadržavanja njihovih identifikatora u indeksu.

## Migracija ključa witness spremišta

`PersistentAnchor.rotate_storage_key(new_key, expected_generation=..., expected_marker=...)` je offline operatorska operacija koja autentificira postojeće stanje starim ključem, provjerava neovisno poznatu generaciju i marker, zapisuje novi HMAC u istoj transakciji i verificira ga prije commita. Novi objekt koristi novi ključ, a stari ključ više ne autentificira aktualni zapis. Zaustaviti servis i sve pisce prije migracije; novu tajnu pohraniti u neovisni secret store prije operacije, zadržati staru do potvrde ishoda te restartati servis s novim ključem. Ako je ishod commita nepoznat, ispitati oba ključa isključivo provjerom očekivanog markera/generacije; nikada ne vraćati stariji witness. Novi storage ključ mora biti različit od API credentiala i drugih ključeva. Ova operacija ne rotira ledger event/subject HMAC niti njegov key ID, ne mijenja marker i ne štiti od kompromitacije starog ključa zajedno sa starim snapshotom. Orkestracija secret storea i migracija ledger ključa ostaju otvorene.
