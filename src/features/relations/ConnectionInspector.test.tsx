import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConnectionInspector, type EdgeStyle } from './index';

const INITIAL_STYLE: EdgeStyle = {
  label: 'sinaliza',
  path: 'rounded',
  color: '#878783',
  direction: 'forward',
};

function ControlledInspector({
  initialStyle = INITIAL_STYLE,
  onChangeSpy,
  onPreviewWidth,
  onDelete = vi.fn(),
  onClose = vi.fn(),
  hasManualRoute,
  onResetRoute,
}: {
  initialStyle?: EdgeStyle;
  onChangeSpy?: (value: EdgeStyle) => void;
  onPreviewWidth?: (width: number | null) => void;
  onDelete?: () => void;
  onClose?: () => void;
  hasManualRoute?: boolean;
  onResetRoute?: () => void;
}) {
  const [style, setStyle] = useState<EdgeStyle>(initialStyle);

  return (
    <ConnectionInspector
      source="Cais Velho"
      target="Farol do Norte"
      value={style}
      onChange={(next) => {
        setStyle(next);
        onChangeSpy?.(next);
      }}
      onPreviewWidth={onPreviewWidth}
      onDelete={onDelete}
      onClose={onClose}
      hasManualRoute={hasManualRoute}
      onResetRoute={onResetRoute}
    />
  );
}

describe('ConnectionInspector', () => {
  it('exibe origem, destino, rótulo e cor em repouso', () => {
    render(<ControlledInspector />);

    expect(screen.getByRole('heading', { name: 'Propriedades' })).toBeInTheDocument();
    expect(screen.getByText('Cais Velho')).toBeInTheDocument();
    expect(screen.getByText('Farol do Norte')).toBeInTheDocument();
    expect(screen.getByLabelText('Rótulo')).toHaveValue('sinaliza');
    expect(screen.getByLabelText('Código hexadecimal da cor')).toHaveValue('#878783');
    expect(screen.getByRole('radio', { name: 'Ortogonal arredondado' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radio', { name: 'Seta para o destino' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('edita rótulo, direção, trajeto e cor preservando as demais propriedades', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();

    render(<ControlledInspector onChangeSpy={onChangeSpy} />);

    const labelInput = screen.getByLabelText('Rótulo');
    await user.clear(labelInput);
    await user.type(labelInput, 'guia');
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      label: 'guia',
      path: 'rounded',
      color: '#878783',
      direction: 'forward',
    });

    await user.click(screen.getByRole('radio', { name: 'Sem seta' }));
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      label: 'guia',
      path: 'rounded',
      color: '#878783',
      direction: 'none',
    });

    await user.click(screen.getByRole('radio', { name: 'Bézier' }));
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      label: 'guia',
      path: 'bezier',
      color: '#878783',
      direction: 'none',
    });

    await user.click(screen.getByRole('radio', { name: 'Ortogonal reto' }));
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      label: 'guia',
      path: 'orthogonal',
      color: '#878783',
      direction: 'none',
    });

    await user.click(screen.getByRole('radio', { name: 'Reta' }));
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      label: 'guia',
      path: 'straight',
      color: '#878783',
      direction: 'none',
    });

    await user.click(screen.getByRole('button', { name: 'Laranja Nexora (#EF4E03)' }));
    await user.click(screen.getByLabelText('Rótulo'));
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      label: 'guia',
      path: 'straight',
      color: '#EF4E03',
      direction: 'none',
    });
  });

  it('valida código HEX digitado e restaura o valor atual ao perder foco se inválido', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();

    render(<ControlledInspector onChangeSpy={onChangeSpy} />);

    const hexInput = screen.getByLabelText('Código hexadecimal da cor');
    await user.clear(hexInput);
    await user.type(hexInput, '#123');
    expect(onChangeSpy).not.toHaveBeenCalled();

    await user.tab();
    expect(hexInput).toHaveValue('#878783');

    await user.clear(hexInput);
    await user.type(hexInput, '#dcdbdb');
    await user.keyboard('{Enter}');
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      ...INITIAL_STYLE,
      color: '#DCDBDB',
    });
  });

  it('aciona exclusão e fechamento por botão ou tecla Escape', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    const onClose = vi.fn();

    render(<ControlledInspector onDelete={onDelete} onClose={onClose} />);

    await user.click(screen.getByRole('button', { name: 'Excluir conexão' }));
    expect(onDelete).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Fechar propriedades' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    const labelInput = screen.getByLabelText('Rótulo');
    labelInput.focus();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('confirma a descrição ao perder foco ou com Ctrl+Enter e preserva as demais propriedades', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();

    render(<ControlledInspector onChangeSpy={onChangeSpy} />);

    const descriptionInput = screen.getByLabelText('Descrição');
    expect(descriptionInput).toHaveValue('');

    await user.type(descriptionInput, 'Rota marítima principal');
    expect(onChangeSpy).not.toHaveBeenCalled();

    await user.tab();
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      ...INITIAL_STYLE,
      description: 'Rota marítima principal',
    });

    await user.clear(descriptionInput);
    await user.type(descriptionInput, 'Sinalização noturna');
    expect(onChangeSpy).toHaveBeenCalledTimes(1);

    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(onChangeSpy).toHaveBeenCalledTimes(2);
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      ...INITIAL_STYLE,
      description: 'Sinalização noturna',
    });

    await user.click(screen.getByRole('radio', { name: 'Seta para a origem' }));
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      ...INITIAL_STYLE,
      direction: 'reverse',
      description: 'Sinalização noturna',
    });
    expect(screen.getByText('Cais Velho')).toBeInTheDocument();
    expect(screen.getByText('Farol do Norte')).toBeInTheDocument();
  });

  it('restaura a descrição anterior com Escape sem confirmar nem fechar o painel', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();
    const onClose = vi.fn();

    render(
      <ControlledInspector
        initialStyle={{ ...INITIAL_STYLE, description: 'Anotação salva' }}
        onChangeSpy={onChangeSpy}
        onClose={onClose}
      />,
    );

    const descriptionInput = screen.getByLabelText('Descrição');
    expect(descriptionInput).toHaveValue('Anotação salva');

    await user.type(descriptionInput, ' rascunho');
    expect(descriptionInput).toHaveValue('Anotação salva rascunho');

    await user.keyboard('{Escape}');
    expect(descriptionInput).toHaveValue('Anotação salva');
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await user.tab();
    expect(onChangeSpy).not.toHaveBeenCalled();
  });

  it('exibe Restaurar trajeto automático apenas quando há trajeto manual e ação configurada', async () => {
    const user = userEvent.setup();
    const onResetRoute = vi.fn();

    const { rerender } = render(<ControlledInspector />);
    expect(
      screen.queryByRole('button', { name: 'Restaurar trajeto automático' }),
    ).not.toBeInTheDocument();

    rerender(<ControlledInspector hasManualRoute={true} onResetRoute={onResetRoute} />);
    const resetButton = screen.getByRole('button', { name: 'Restaurar trajeto automático' });
    await user.click(resetButton);
    expect(onResetRoute).toHaveBeenCalledTimes(1);
  });

  it('permite selecionar Setas nas duas pontas sem inverter extremidades nem perder propriedades', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();

    render(
      <ControlledInspector
        initialStyle={{
          ...INITIAL_STYLE,
          description: 'Troca bidirecional',
          strokeWidth: 3,
          strokePattern: 'dashed',
        }}
        onChangeSpy={onChangeSpy}
      />,
    );

    const bothRadio = screen.getByRole('radio', { name: 'Setas nas duas pontas' });
    expect(bothRadio).toHaveAttribute('aria-checked', 'false');

    await user.click(bothRadio);
    expect(bothRadio).toHaveAttribute('aria-checked', 'true');
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      label: 'sinaliza',
      description: 'Troca bidirecional',
      path: 'rounded',
      color: '#878783',
      direction: 'both',
      strokeWidth: 3,
      strokePattern: 'dashed',
    });
    expect(screen.getByText('Cais Velho')).toBeInTheDocument();
    expect(screen.getByText('Farol do Norte')).toBeInTheDocument();
  });

  it('faz prévia ao vivo da espessura, confirma uma única vez ao soltar e permite restaurar o padrão', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();
    const onPreviewWidth = vi.fn();

    render(
      <ControlledInspector
        onChangeSpy={onChangeSpy}
        onPreviewWidth={onPreviewWidth}
      />,
    );

    const widthSlider = screen.getByRole('slider', { name: 'Espessura' });
    const resetWidthBtn = screen.getByRole('button', { name: 'Restaurar espessura padrão' });

    expect(widthSlider).toHaveValue('1.5');
    expect(screen.getByText('1,5 px')).toBeInTheDocument();
    expect(resetWidthBtn).toBeDisabled();

    fireEvent.pointerDown(widthSlider);
    fireEvent.change(widthSlider, { target: { value: '2.5' } });
    fireEvent.change(widthSlider, { target: { value: '4' } });

    expect(onPreviewWidth).toHaveBeenNthCalledWith(1, 2.5);
    expect(onPreviewWidth).toHaveBeenNthCalledWith(2, 4);
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(screen.getByText('4 px')).toBeInTheDocument();

    fireEvent.pointerUp(widthSlider);

    expect(onPreviewWidth).toHaveBeenLastCalledWith(null);
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      ...INITIAL_STYLE,
      strokeWidth: 4,
    });
    expect(resetWidthBtn).toBeEnabled();

    await user.click(resetWidthBtn);
    expect(onChangeSpy).toHaveBeenCalledTimes(2);
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      ...INITIAL_STYLE,
      strokeWidth: 1.5,
    });
    expect(screen.getByText('1,5 px')).toBeInTheDocument();
    expect(resetWidthBtn).toBeDisabled();
  });

  it('cancela prévia de espessura com Escape sem confirmar nem fechar o painel', () => {
    const onChangeSpy = vi.fn();
    const onPreviewWidth = vi.fn();
    const onClose = vi.fn();

    render(
      <ControlledInspector
        onChangeSpy={onChangeSpy}
        onPreviewWidth={onPreviewWidth}
        onClose={onClose}
      />,
    );

    const widthSlider = screen.getByRole('slider', { name: 'Espessura' });
    fireEvent.pointerDown(widthSlider);
    fireEvent.change(widthSlider, { target: { value: '6' } });
    expect(onPreviewWidth).toHaveBeenLastCalledWith(6);

    fireEvent.keyDown(widthSlider, { key: 'Escape' });
    expect(onPreviewWidth).toHaveBeenLastCalledWith(null);
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('1,5 px')).toBeInTheDocument();
  });

  it('cancela prévia de espessura com pointercancel sem confirmar', () => {
    const onChangeSpy = vi.fn();
    const onPreviewWidth = vi.fn();

    render(
      <ControlledInspector
        onChangeSpy={onChangeSpy}
        onPreviewWidth={onPreviewWidth}
      />,
    );

    const widthSlider = screen.getByRole('slider', { name: 'Espessura' });
    fireEvent.pointerDown(widthSlider);
    fireEvent.change(widthSlider, { target: { value: '5' } });
    expect(onPreviewWidth).toHaveBeenLastCalledWith(5);

    fireEvent.pointerCancel(widthSlider);
    expect(onPreviewWidth).toHaveBeenLastCalledWith(null);
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(screen.getByText('1,5 px')).toBeInTheDocument();
  });

  it('agrupa ajustes de espessura por teclado até keyup e registra dois gestos separados', () => {
    const onChangeSpy = vi.fn();
    const onPreviewWidth = vi.fn();

    render(
      <ControlledInspector
        onChangeSpy={onChangeSpy}
        onPreviewWidth={onPreviewWidth}
      />,
    );

    const widthSlider = screen.getByRole('slider', { name: 'Espessura' });

    // Gesto 1: teclado (ArrowRight repetido até keyup)
    fireEvent.keyDown(widthSlider, { key: 'ArrowRight' });
    fireEvent.change(widthSlider, { target: { value: '2' } });
    fireEvent.keyDown(widthSlider, { key: 'ArrowRight', repeat: true });
    fireEvent.change(widthSlider, { target: { value: '2.5' } });
    expect(onChangeSpy).not.toHaveBeenCalled();

    fireEvent.keyUp(widthSlider, { key: 'ArrowRight' });
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      ...INITIAL_STYLE,
      strokeWidth: 2.5,
    });

    // Gesto 2: arraste separado
    fireEvent.pointerDown(widthSlider);
    fireEvent.change(widthSlider, { target: { value: '4' } });
    fireEvent.pointerUp(widthSlider);
    expect(onChangeSpy).toHaveBeenCalledTimes(2);
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      ...INITIAL_STYLE,
      strokeWidth: 4,
    });
  });

  it('agrupa vários tons do seletor nativo de cor, cancela com Escape e ignora volta à cor inicial', () => {
    const onChangeSpy = vi.fn();
    const onPreviewColor = vi.fn();
    const onClose = vi.fn();

    render(
      <ConnectionInspector
        source="Cais Velho"
        target="Farol do Norte"
        value={INITIAL_STYLE}
        onChange={onChangeSpy}
        onPreviewColor={onPreviewColor}
        onDelete={vi.fn()}
        onClose={onClose}
      />,
    );

    const picker = screen.getByLabelText('Selecionar cor da conexão');

    // Múltiplos tons no seletor nativo ficam em prévia
    fireEvent.change(picker, { target: { value: '#112233' } });
    fireEvent.change(picker, { target: { value: '#445566' } });
    expect(onPreviewColor).toHaveBeenLastCalledWith('#445566');
    expect(onChangeSpy).not.toHaveBeenCalled();

    // Esc cancela prévia sem fechar painel
    fireEvent.keyDown(picker, { key: 'Escape' });
    expect(onPreviewColor).toHaveBeenLastCalledWith(null);
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Voltar à cor inicial antes de confirmar não gera commit
    fireEvent.change(picker, { target: { value: '#ef4e03' } });
    fireEvent.change(picker, { target: { value: '#878783' } });
    fireEvent.blur(picker);
    expect(onChangeSpy).not.toHaveBeenCalled();
  });

  it('alterna padrão do traço entre Contínuo, Tracejado e Pontilhado preservando os demais campos', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();

    render(
      <ControlledInspector
        initialStyle={{ ...INITIAL_STYLE, direction: 'both', strokeWidth: 2.5 }}
        onChangeSpy={onChangeSpy}
      />,
    );

    const solidRadio = screen.getByRole('radio', { name: 'Contínuo' });
    const dashedRadio = screen.getByRole('radio', { name: 'Tracejado' });
    const dottedRadio = screen.getByRole('radio', { name: 'Pontilhado' });

    expect(solidRadio).toHaveAttribute('aria-checked', 'true');

    await user.click(dashedRadio);
    expect(dashedRadio).toHaveAttribute('aria-checked', 'true');
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      ...INITIAL_STYLE,
      direction: 'both',
      strokeWidth: 2.5,
      strokePattern: 'dashed',
    });

    await user.click(dottedRadio);
    expect(dottedRadio).toHaveAttribute('aria-checked', 'true');
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      ...INITIAL_STYLE,
      direction: 'both',
      strokeWidth: 2.5,
      strokePattern: 'dotted',
    });

    await user.click(solidRadio);
    expect(solidRadio).toHaveAttribute('aria-checked', 'true');
    expect(onChangeSpy).toHaveBeenLastCalledWith({
      ...INITIAL_STYLE,
      direction: 'both',
      strokeWidth: 2.5,
      strokePattern: 'solid',
    });
  });
});
