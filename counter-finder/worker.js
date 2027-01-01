import {createCounter} from "./counter.js";

// Only static release assets cross the network. All edits and scoring stay here.
async function asset(url, integrity) {
  const response = await fetch(url, {credentials: "omit", referrerPolicy: "no-referrer", integrity});
  if (!response.ok) throw Error("Model asset unavailable");
  return response;
}

async function start() {
  const config = await (await asset("/config.json")).json();
  const {url, catalogIntegrity, weightsIntegrity} = config.dataSources.counterFinder;
  if (!catalogIntegrity || !weightsIntegrity) throw Error("Incomplete model configuration");
  const [catalog, weights, wasm] = await Promise.all([
    asset(new URL("catalog.json", url), catalogIntegrity).then(response => response.json()),
    asset(new URL("weights.f32", url), weightsIntegrity).then(response => response.arrayBuffer()),
    asset("./scorer.wasm").then(response => response.arrayBuffer())
  ]);
  const core = createCounter(catalog);
  const net = core.network(wasm, new Uint8Array(weights));
  self.onmessage = ({data}) => {
    const {id, state, search, advice} = data;
    try {
      const result = state.second ? core.double(net, state, search) : advice ? core.advise(net, state, advice) :
        search ? core.search(net, state) : {current: net.prepare(state)(state.mine)};
      self.postMessage({id, result});
    } catch (error) {
      self.postMessage({id, error: error.message});
    }
  };
  self.postMessage({catalog, weightsIntegrity});
}

start().catch(() => self.postMessage({error: "Model initialization failed"}));
