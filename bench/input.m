#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

// In-process AppKit events. Never post HID input globally or move the pointer.
int kern_input(void *ptr,int kind,double x,double y,int dx,int dy) {
 NSWindow *window=(__bridge NSWindow*)ptr;
 if(!NSThread.isMainThread || !window.isVisible)return -1;
 NSView *view=window.contentView;
 NSPoint local=NSMakePoint(x,view.flipped?y:NSHeight(view.bounds)-y);
 NSPoint point=[view convertPoint:local toView:nil];
 NSView *hit=[view hitTest:local];
 if(!hit)return -2;
 if(kind==9){
   if(![hit isKindOfClass:WKWebView.class])return -4;
   WKSnapshotConfiguration *cfg=[WKSnapshotConfiguration new];
   cfg.rect=CGRectMake(x-50,y-80,100,160);
   [(WKWebView*)hit takeSnapshotWithConfiguration:cfg completionHandler:^(NSImage *image,NSError *error){
     if(error||!image){printf("KERN_IMAGE %d failed\n",dx);fflush(stdout);return;}
     NSBitmapImageRep *pixels=[NSBitmapImageRep imageRepWithData:image.TIFFRepresentation];
     uint64_t hash=1469598103934665603ULL;
     for(NSInteger i=0;i<pixels.pixelsHigh;i++){
       unsigned char *row=pixels.bitmapData+i*pixels.bytesPerRow;
       for(NSInteger j=0;j<pixels.pixelsWide*pixels.bitsPerPixel/8;j++)hash=(hash^row[j])*1099511628211ULL;
     }
     printf("KERN_IMAGE %d %llx\n",dx,hash);fflush(stdout);
   }];return 1;
 }
 if(kind==3){
   [window setContentSize:NSMakeSize(dx,dy)];return 1;
 }
 if(kind>=10&&kind<=15){
    NSString *chars=@[@"b",@"z",@"Z",@"i",@"w",@"d"][kind-10];
    const unsigned short codes[]={11,6,6,34,13,2};
    NSEventModifierFlags modifiers=NSEventModifierFlagCommand|(kind==12?NSEventModifierFlagShift:0);
    NSEvent *key=[NSEvent keyEventWithType:NSEventTypeKeyDown location:point modifierFlags:modifiers timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber context:nil characters:chars charactersIgnoringModifiers:chars isARepeat:NO keyCode:codes[kind-10]];
    BOOL menu=[NSApp.mainMenu performKeyEquivalent:key];if(!menu)[window sendEvent:key];printf("KERN_KEY %d menu=%d\n",kind,menu);fflush(stdout);
    return 1;
 }
 if(kind==2){
   // Page Down, Page Up or Right Arrow.
   NSString *chars=dx?@"\uf703":(dy>0?@"\uf72d":@"\uf72c");
   for(int i=0;i<2;i++){
     NSEvent *event=[NSEvent keyEventWithType:i?NSEventTypeKeyUp:NSEventTypeKeyDown location:point modifierFlags:NSEventModifierFlagFunction|NSEventModifierFlagNumericPad timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber context:nil characters:chars charactersIgnoringModifiers:chars isARepeat:NO keyCode:dx?124:(dy>0?121:116)];
     [window sendEvent:event];
   }
   return 1;
 }
 if(kind==1){
   for(int i=0;i<2;i++){
     NSEvent *event=[NSEvent mouseEventWithType:i?NSEventTypeLeftMouseUp:NSEventTypeLeftMouseDown location:point modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber context:nil eventNumber:1 clickCount:1 pressure:i?0:1];
     [window sendEvent:event];
   }
   return 1;
 }

 CGEventRef cg=CGEventCreateScrollWheelEvent(NULL,kind==8?kCGScrollEventUnitLine:kCGScrollEventUnitPixel,2,-dy,-dx);
 NSPoint screen=[window convertPointToScreen:point];
 CGEventSetLocation(cg,CGPointMake(screen.x,NSMaxY(NSScreen.screens.firstObject.frame)-screen.y));
 if(kind==5)CGEventSetIntegerValueField(cg,kCGScrollWheelEventScrollPhase,kCGScrollPhaseBegan);
 if(kind==6)CGEventSetIntegerValueField(cg,kCGScrollWheelEventScrollPhase,kCGScrollPhaseChanged);
 if(kind==7)CGEventSetIntegerValueField(cg,kCGScrollWheelEventScrollPhase,kCGScrollPhaseEnded);
 CGEventSetIntegerValueField(cg,kCGMouseEventWindowUnderMousePointer,window.windowNumber);
 CGEventSetIntegerValueField(cg,kCGMouseEventWindowUnderMousePointerThatCanHandleThisEvent,window.windowNumber);
 NSEvent *event=[NSEvent eventWithCGEvent:cg];
 CFRelease(cg);
 if(!event)return -3;
 if(kind==4)[hit scrollWheel:event];else [window sendEvent:event];
 return event.hasPreciseScrollingDeltas ? 2:1;
}
