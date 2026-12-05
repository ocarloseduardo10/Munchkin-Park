import { Pipe, PipeTransform } from '@angular/core';

/**
 * Formata CENTAVOS INTEIROS como moeda brasileira (2495 -> "R$ 24,95").
 * v3.3: TODO o sistema transporta centavos inteiros; a divisão por 100 (e o
 * arredetondamento de exibição) acontece APENAS aqui, na borda de exibição.
 */
@Pipe({ name: 'real' })
export class RealPipe implements PipeTransform {
  private readonly fmt = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });

  transform(centavos: number | null | undefined): string {
    if (centavos == null || !Number.isFinite(centavos)) return 'R$ 0,00';
    return this.fmt.format(centavos / 100);
  }
}
