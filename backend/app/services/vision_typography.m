// Reads an oriented PNG on stdin; writes only recognized text and line bounds.
#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
#include <stdio.h>

int main(void) {
    @autoreleasepool {
        NSData *input = [[NSFileHandle fileHandleWithStandardInput] readDataToEndOfFile];
        if (!input.length) return 1;
        VNRecognizeTextRequest *request = [VNRecognizeTextRequest new];
        request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
        request.usesLanguageCorrection = NO;
        request.recognitionLanguages = @[@"en-US", @"zh-Hans"];
        request.minimumTextHeight = 0.012;
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithData:input options:@{}];
        NSError *error = nil;
        if (![handler performRequests:@[request] error:&error]) {
            fprintf(stderr,"Vision recognition failed: %s\n",error.localizedDescription.UTF8String);
            return 2;
        }
        NSMutableArray *rows = [NSMutableArray array];
        for (VNRecognizedTextObservation *observation in request.results) {
            VNRecognizedText *candidate = [observation topCandidates:1].firstObject;
            if (!candidate.string.length) continue;
            CGRect box = observation.boundingBox;
            [rows addObject:@{@"text":candidate.string, @"confidence":@(candidate.confidence),
                              @"x":@(box.origin.x), @"y":@(1.-CGRectGetMaxY(box)),
                              @"width":@(box.size.width), @"height":@(box.size.height)}];
        }
        NSData *output = [NSJSONSerialization dataWithJSONObject:rows options:0 error:&error];
        if (!output) return 3;
        [[NSFileHandle fileHandleWithStandardOutput] writeData:output];
        return 0;
    }
}
