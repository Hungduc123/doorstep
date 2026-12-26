import { type FormEvent, useState } from "react";
import { useHouse } from "@/state/use-house";
import { type Address, type AddressReading, findLookAlike, readAddress, sameAddress, type SavedAddress } from "@/wallet/address";
import { findPeople, MAX_NAME, type NameProblem, readName } from "@/wallet/people";
import { forgetAddress, renameAddress, saveAddress } from "@/wallet/sent";
import { PencilIcon, PlusIcon } from "./icons";
import { Notice } from "./notice";
import styles from "./people-panel.module.css";
import { PersonLine } from "./person-line";
import { Row, Rows } from "./row";
import { whose } from "./words";

const NAME_PROBLEM: Record<NameProblem, string> = {
  empty: "Enter a name.",
  taken: "Somebody else has this name already.",
};

function explain(reading: Exclude<AddressReading, { ok: true }>): string {
  if (reading.problem === "length") return `An address has 40 characters after 0x. This one has ${reading.characters}.`;
  if (reading.problem === "typo") return "At least one character in this address is wrong. Copy it again.";
  return "Enter a complete address: one that starts with 0x, or one on Solana.";
}

/** Everybody whose address you saved. Picking somebody starts a transfer to them. */
export function PeoplePanel() {
  const { open, saved, form, startSending } = useHouse();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Address | "new" | null>(null);
  const found = findPeople(saved, search);
  const done = () => setEditing(null);

  return (
    <section aria-label="People">
      <div className={styles.head}>
        <input
          type="search"
          aria-label="Search people"
          placeholder={saved.length > 0 ? `Search ${saved.length} ${saved.length === 1 ? "person" : "people"}` : "Nobody saved yet"}
          autoComplete="off"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <button type="button" className="button-outline" onClick={() => setEditing("new")}>
          <PlusIcon /> Add
        </button>
      </div>

      {editing === "new" && (
        <PersonForm person={null} onSave={(person) => (open.addresses.set(saveAddress(person)), setSearch(""), done())} onCancel={done} />
      )}
      {saved.length === 0 && editing !== "new" && (
        <p className={styles.empty}>
          Save the addresses you send to. You then see a name, and Doorstep can warn you about an address that only looks like it.
        </p>
      )}
      {saved.length > 0 && found.length === 0 && <p className={styles.empty}>Nobody is called “{search.trim()}”.</p>}

      {found.length > 0 && (
        <Rows>
          {found.map((person) =>
            editing === person.address ? (
              <li key={person.address}>
                <PersonForm
                  person={person}
                  onSave={({ name }) => (open.addresses.set(renameAddress(person.address, name)), done())}
                  onForget={() => (open.addresses.set(forgetAddress(person.address)), done())}
                  onCancel={done}
                />
              </li>
            ) : (
              <Row
                key={person.address}
                isPicked={form.recipient !== null && sameAddress(form.recipient, person.address)}
                onPick={() => startSending({ to: person.address })}
                extra={
                  <button
                    type="button"
                    className={`icon-button ${styles.edit}`}
                    aria-label={`Change ${person.name}`}
                    onClick={() => setEditing(person.address)}
                  >
                    <PencilIcon />
                  </button>
                }
              >
                <PersonLine {...person} />
              </Row>
            ),
          )}
        </Rows>
      )}
    </section>
  );
}

type FormProps = {
  /** Null for somebody new. */
  person: SavedAddress | null;
  onSave(person: SavedAddress): void;
  onForget?(): void;
  onCancel(): void;
};

function PersonForm({ person, onSave, onForget, onCancel }: FormProps) {
  const { saved, known } = useHouse();
  const [name, setName] = useState(person?.name ?? "");
  const [text, setText] = useState("");
  const [attempted, setAttempted] = useState(false);

  const address = person?.address ?? null;
  const typed = readAddress(text);
  const readable = address ?? (typed.ok ? typed.address : null);
  const reading = readName(name, saved, readable);
  const savedAs = !address && readable && saved.find((other) => sameAddress(other.address, readable));
  const lookAlike = !address && readable && findLookAlike(readable, known);
  const nameProblem = "problem" in reading ? NAME_PROBLEM[reading.problem] : null;
  const addressProblem = savedAs
    ? `You saved this address as ${savedAs.name}.`
    : typed.ok || address
      ? null
      : explain(typed);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (readable && !addressProblem && "name" in reading) onSave({ name: reading.name, address: readable });
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <label>
        Name
        <input
          autoFocus
          autoComplete="off"
          maxLength={MAX_NAME}
          value={name}
          aria-invalid={attempted && nameProblem !== null}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      {attempted && nameProblem && <p role="alert">{nameProblem}</p>}
      {address ? (
        <p className={styles.address} translate="no">
          {address}
        </p>
      ) : (
        <label>
          Address
          <input
            className={styles.typed}
            autoComplete="off"
            spellCheck={false}
            placeholder="0x… or an address on Solana"
            value={text}
            aria-invalid={attempted && addressProblem !== null}
            onChange={(event) => setText(event.target.value.replace(/\s+/g, ""))}
          />
        </label>
      )}
      {attempted && !address && addressProblem && <p role="alert">{addressProblem}</p>}
      {lookAlike && (
        <Notice level="confirm" title={`This is not ${whose(lookAlike)}`}>
          <p>Both ends are the same, but the middle is different. Scammers make addresses like this. Only save it if you are sure.</p>
        </Notice>
      )}
      <div className={styles.buttons}>
        <button type="submit" className="button-outline">
          Save
        </button>
        <button type="button" className="button-text" onClick={onCancel}>
          Cancel
        </button>
        {onForget && (
          <button type="button" className={`button-text ${styles.forget}`} onClick={onForget}>
            Remove {person!.name}
          </button>
        )}
      </div>
    </form>
  );
}
