import type {
  ComponentManifest,
  ComponentReference,
} from "@vl-stack/contracts";

export interface RegistryLookup {
  get(reference: ComponentReference): ComponentManifest | undefined;
}

function key(reference: ComponentReference): string {
  return `${reference.kind}:${reference.id}`;
}

export function resolveDependencies(
  registry: RegistryLookup,
  target: ComponentReference,
): ComponentManifest[] {
  const resolved: ComponentManifest[] = [];
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const stack: string[] = [];

  function visit(reference: ComponentReference): void {
    const currentKey = key(reference);

    if (visited.has(currentKey)) return;

    if (visiting.has(currentKey)) {
      const cycleStart = stack.indexOf(currentKey);
      const cycle = [...stack.slice(cycleStart), currentKey];

      throw new Error(
        `Ciclo de dependências detectado: ${cycle.join(" -> ")}`,
      );
    }

    const component = registry.get(reference);

    if (!component) {
      throw new Error(`Componente não encontrado: ${currentKey}`);
    }

    visiting.add(currentKey);
    stack.push(currentKey);

    for (const dependency of component.dependencies) {
      visit(dependency);
    }

    stack.pop();
    visiting.delete(currentKey);
    visited.add(currentKey);
    resolved.push(component);
  }

  visit(target);

  return resolved;
}
