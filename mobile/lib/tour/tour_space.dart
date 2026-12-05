import 'dart:math' as math;

import 'package:flutter/widgets.dart';

import 'tour.dart';

class TourSpace extends StatefulWidget {
  const TourSpace({super.key, this.alreadyClear = 32, this.onChanged});

  final double alreadyClear;
  final VoidCallback? onChanged;

  @override
  State<TourSpace> createState() => _TourSpaceState();
}

class _TourSpaceState extends State<TourSpace> {
  double _height = 0;

  @override
  Widget build(BuildContext context) {
    final tour = TourScope.maybeOf(context);
    if (tour == null) return const SizedBox.shrink();
    return ValueListenableBuilder<double>(
      valueListenable: tour.coachReach,
      builder: (context, reach, _) {
        final height = tour.coachBelow && reach > 0 ? math.max(0.0, reach + 8 - widget.alreadyClear) : 0.0;
        if (height != _height) {
          _height = height;
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) widget.onChanged?.call();
          });
        }
        return SizedBox(height: height);
      },
    );
  }
}
