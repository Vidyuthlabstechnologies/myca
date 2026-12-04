import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

class HeightReport extends SingleChildRenderObjectWidget {
  const HeightReport({super.key, required this.onHeight, required super.child});

  final ValueChanged<double> onHeight;

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderHeightReport(onHeight);

  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) {
    (renderObject as _RenderHeightReport)
      ..onHeight = onHeight
      ..markNeedsLayout();
  }
}

class _RenderHeightReport extends RenderProxyBox {
  _RenderHeightReport(this.onHeight);

  ValueChanged<double> onHeight;

  @override
  void performLayout() {
    super.performLayout();
    final height = size.height;
    WidgetsBinding.instance.addPostFrameCallback((_) => onHeight(height));
  }
}
