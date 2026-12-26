import { useHouse } from "@/state/use-house";
import { type NetworkId, networkById, readNetworkId } from "@/wallet/networks";
import { Dropdown } from "./dropdown";
import { NetworkLine } from "./network-line";
import panel from "./panel.module.css";

const ALL = "all";
const SETTINGS = "settings";

/** Which network the lists are about. The choice stays the same from one room to the next. */
export function NetworkPicker() {
  const { shown, network, pickNetwork, setSettingsAreOpen } = useHouse();
  const line = (id: NetworkId) => {
    const { name } = networkById(id);
    return { value: String(id), text: name, content: <NetworkLine id={id} name={name} /> };
  };
  return (
    <Dropdown
      label="Network"
      className={panel.filter}
      value={network === null ? ALL : String(network)}
      onChange={(value) => (value === SETTINGS ? setSettingsAreOpen(true) : pickNetwork(readNetworkId(value)))}
      choices={[
        { value: ALL, text: "All networks", content: <NetworkLine id={null} name="All networks" /> },
        ...shown.map(line),
        { value: SETTINGS, text: "Show or hide networks", content: "Show or hide networks…" },
      ]}
    />
  );
}
